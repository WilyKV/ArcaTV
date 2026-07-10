# ADR-0011 — Déclenchement asynchrone du traitement d'import (milestone M1)

- **Statut** : Acceptée
- **Date** : 2026-07-10

## Contexte

Le pipeline de résolution d'import (`ProcessImportJobUseCase.execute(jobId, userId)`) 
est complet, idempotent, rejouable (statut-curseur ImportRecordStatus, records PENDING 
re-scannés, writers idempotents, flush-avant-marquage), mais n'était déclenché par 
aucune route : `POST /import` crée le job en PENDING et renvoie 202, sans traitement.

**Besoin** : déclencher le traitement en tâche de fond après le 202 (sans bloquer la 
réponse HTTP), et reprendre les jobs interrompus (PENDING/PROCESSING) au démarrage de 
l'API.

**Contrainte** : le broker durable (BullMQ) est explicitement hors périmètre M1 
(backlog post-M1).

## Décision

### 1. Ordonnancement in-process (fire-and-forget)

**Choix** : déclenchement fire-and-forget (Promise détachée) juste après la création 
du job dans le controller, via un service dédié `ImportJobScheduler` (couche interface). 
La réponse 202 revient immédiatement.

```typescript
// apps/api/src/import/interface/import.controller.ts
@Post('upload')
@HttpCode(202)
async uploadImport(
  @CurrentUser() userId: string,
  @Body() body: UploadImportDto,
): Promise<ImportJobResponseDto> {
  const job = await this.createImportJobUseCase.execute(userId, body.file);
  
  // Fire-and-forget : déclencher le traitement sans bloquer
  this.importJobScheduler.scheduleJobProcessing(job.id, userId).catch(error => {
    this.logger.error('Unhandled error in import processing', {
      jobId: job.id,
      userId,
      errorName: error.constructor.name,
    });
  });
  
  return this.importJobMapper.toDtoFromEntity(job);
}
```

### 2. Reprise au boot (ApplicationBootstrap)

**Choix** : `ImportJobScheduler implements OnApplicationBootstrap` balaie les jobs 
runnable (`findAllRunnable()` = statut PENDING/PROCESSING, tous utilisateurs) et 
relance `execute()` pour chacun avec SON userId. 

**Balayage cross-utilisateurs** : exception interne documentée à ADR-0009 (jamais 
une route HTTP ; le userId de chaque job scope toute l'écriture aval).

```typescript
// apps/api/src/import/interface/import-job.scheduler.ts
@Injectable()
export class ImportJobScheduler implements OnApplicationBootstrap {
  private inFlight = new Set<string>();  // Mutex en mémoire

  async onApplicationBootstrap(): Promise<void> {
    const runnable = await this.importJobRepository.findAllRunnable();
    
    for (const job of runnable) {
      this.scheduleJobProcessing(job.id, job.userId).catch(error => {
        this.logger.error('Failed to reschedule job on boot', {
          jobId: job.id,
          userId: job.userId,
          errorName: error.constructor.name,
        });
      });
    }
  }

  async scheduleJobProcessing(jobId: string, userId: string): Promise<void> {
    if (this.inFlight.has(jobId)) {
      return;  // Déjà en cours de traitement
    }

    this.inFlight.add(jobId);

    try {
      await this.processImportJobUseCase.execute(jobId, userId);
    } finally {
      this.inFlight.delete(jobId);
    }
  }
}
```

### 3. Mutex en mémoire (mono-instance)

**Choix** : un `Set<jobId>` en mémoire (inFlight) empêche deux traitements concurrents 
du même job (couvre chevauchement trigger-post-upload / reprise-au-boot / ré-upload).

**Hypothèse mono-instance assumée** : mono-process ; le Set n'offre pas d'exclusion 
inter-répliques.

**Garde DB secondaire** : `markProcessing` conditionnel (WHERE status=PENDING) préserve 
`startedAt` au resume :

```typescript
// apps/api/src/import/infrastructure/import-job.repository.ts
async markProcessing(jobId: string): Promise<void> {
  // WHERE status=PENDING pour éviter les re-entrances distribués
  await this.prisma.importJob.updateMany({
    where: {
      id: jobId,
      status: ImportJobStatus.PENDING,
    },
    data: {
      status: ImportJobStatus.PROCESSING,
      startedAt: new Date(),
    },
  });
}
```

### 4. Politique d'erreur (pas de marquage FAILED)

**Choix** : sur exception inattendue échappant à l'isolation par-record, le job est 
**laissé en PROCESSING** (repris au prochain boot), PAS marqué FAILED.

**Justification** : 
- `FAILED` serait un cul-de-sac (idempotence checksum → no-op au ré-upload ; pas 
  d'endpoint retry en M1) et casserait l'invariant « records restent PENDING pour 
  rejeu sûr ».
- Une seule tentative par déclenchement (pas de retry in-process infini).

**Erreur loguée** (pino/Logger) sans PII : jobId, userId, nom de classe d'erreur ; 
jamais le payload/message brut.

```typescript
// apps/api/src/import/application/use-cases/process-import-job.use-case.ts
async execute(jobId: string, userId: string): Promise<void> {
  try {
    const job = await this.importJobRepository.findById(jobId, userId);
    if (!job) throw new NotFoundException('Job not found');

    await this.importJobRepository.markProcessing(jobId);
    
    // Traitement par chunks → chaque record isolé
    await this.processChunksByRecordStatus(jobId, userId);
    
    // Flush + marquage COMPLETED uniquement si succès
    await this.importJobRepository.markCompleted(jobId, new Date());
  } catch (error) {
    // Laisser le job en PROCESSING = repris au boot
    this.logger.error('Unexpected error during import processing', {
      jobId,
      userId,
      errorName: error?.constructor?.name,
    });
    throw error;  // Remonter pour que le caller le log aussi
  }
}
```

### 5. Progression (compteurs dérivés)

**Choix** : compteurs (`processedRecords`/`unresolvedRecords`) dérivés de 
COUNT(ImportRecord par statut) et rafraîchis par chunk → polling via `GET /import/:id` 
voit la progression avancer.

**Aucun changement de contrat shared** : champs déjà présents ; FAILED déjà dans 
l'enum.

```typescript
// apps/api/src/import/application/dtos/import-job-response.dto.ts
export interface ImportJobResponseDto {
  id: string;
  status: ImportJobStatus;
  processedRecords: number;    // COUNT(status IN (SUCCESS, PARTIAL_FAILURE))
  unresolvedRecords: number;   // COUNT(status = PENDING)
  totalRecords: number;
  createdAt: Date;
  startedAt?: Date;
  completedAt?: Date;
}
```

## Alternatives rejetées

### BullMQ / broker durable

**Approche** : utiliser un broker durable (Redis, RabbitMQ) pour la queue d'imports.

**Désavantage** : 
- Reporté post-M1 (dépendance + infra Redis ; YAGNI pour M1 mono-instance).
- Complexité prématurée.

**Verdict** : Rejeté en M1. L'ADR-0011 est explicitement le prédécesseur d'un futur ADR 
« broker durable ».

### Cron @nestjs/schedule balayant les PENDING

**Approche** : ajouter une tâche cron qui, toutes les 30 secondes, balaie les jobs 
PENDING/PROCESSING.

**Désavantage** : 
- Dépendance supplémentaire.
- Latence de tick inutile vu qu'on réagit à un upload + un boot.

**Verdict** : Rejeté. Le fire-and-forget + boot-sweep couvre les deux cas sans polling 
périodique.

### Marquage FAILED automatique

**Approche** : si le traitement échoue, marquer le job FAILED et renoncer au retry.

**Désavantage** : 
- Cul-de-sac irrécupérable sans endpoint retry.
- Casse l'invariant « records restent PENDING pour rejeu sûr ».

**Verdict** : Rejeté en M1.

## Conséquences / Dette assumée

- **Mono-instance requis** : tant que BullMQ n'est pas introduit. À documenter 
  explicitement pour le déploiement (README + issue de suivi).
- **Risque de boot-loop** : borné sur un bug déterministe (une tentative par boot). 
  Observable via logs, cappable ultérieurement par une colonne `retryCount`/dead-letter 
  (dette tracée dans `todo.md`).
- **Perte du dedup « oldest watchedAt » inter-chunk** : cosmétique, jamais une perte 
  de watch (records restent en base tant que non-marqués SUCCESS).
- **Front (polling UI)** : tranche séparée (T-g, hors scope ADR-0011).

## Dépendances

- **ADR-0009** (Isolation BOLA/IDOR) : balayage cross-utilisateurs au boot est une 
  exception interne documentée.
- **ADR-0010** (Idempotence) : le pipeline est déjà idempotent.
- **Schema Prisma** : table ImportJob avec colonnes status, startedAt, completedAt 
  (déjà présentes).

## Prochaines étapes (ordre de priorité)

1. **M1 Sprint 1** : Implémenter `ImportJobScheduler` + `OnApplicationBootstrap` 
   + tests unitaires du mutex en-mémoire.
2. **M1 Sprint 1** : Intégrer le fire-and-forget au controller `POST /import/upload`.
3. **M1 Sprint 2** : Stress-test : uploads concurrents, redémarrages (kernel, pod) 
   au milieu d'un traitement.
4. **Documentation** : ajouter section « Déploiement mono-instance » au README + issue 
   de suivi pour l'ADR-012 « Broker durable ».
5. **M1 Sprint 2** : Implémenter débouncing inter-bootstrap (tracker du dernier boot, 
   skip cleanup ultra-rapide si déjà lancé 2 sec ago).
