-- CaseInsensitiveUniqueIndex: List name uniqueness is per-user AND
-- case-insensitive (e.g. "Feel-Good Shows" and "feel-good shows" collide).
-- Prisma has no declarative support for an expression index (as of this
-- Prisma version), so this unique index is added by hand here — same
-- rationale as the show/movie exclusivity CHECK constraints in
-- 20260705193119_init/migration.sql. `PrismaListsRepository.createList`
-- catches the resulting P2002 (see CreateListUseCase/RenameListUseCase) and
-- surfaces it as `DuplicateListNameError` (409) — never silently absorbed
-- into an idempotent success, unlike favorites/list-items.
CREATE UNIQUE INDEX "lists_user_id_lower_name_key" ON "lists" (user_id, lower(name));
