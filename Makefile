# Bingelog — raccourcis de dev (ports non-défaut, définis dans .env)
# Postgres tourne en Docker, l'API et le front tournent sur l'hôte.
# Usage : `make` (aide), `make dev`, `make api`, `make web`, `make db`...
SHELL := /bin/bash
.DEFAULT_GOAL := help

# Charge .env dans l'environnement de chaque recette (WEB_PORT, API_PORT_INTERNAL,
# POSTGRES_PORT, DATABASE_URL, JWT_ACCESS_SECRET, VITE_API_BASE_URL...).
LOADENV := set -a; [ -f .env ] && source ./.env; set +a

.PHONY: help install db db-stop migrate seed api web dev stop logs

help: ## Affiche cette aide
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | \
		awk 'BEGIN{FS=":.*?## "}{printf "  \033[36m%-10s\033[0m %s\n", $$1, $$2}'

install: ## Installe les dépendances (pnpm)
	pnpm install

db: ## Démarre Postgres en Docker (port depuis .env)
	docker compose up -d postgres

db-stop: ## Arrête le conteneur Postgres
	docker compose stop postgres

migrate: ## Applique les migrations Prisma
	@$(LOADENV); pnpm --filter @bingelog/api prisma:migrate:deploy

seed: ## Remplit la base (seed)
	@$(LOADENV); pnpm --filter @bingelog/api prisma:seed

api: ## Lance l'API NestJS en watch (env depuis .env)
	@$(LOADENV); pnpm --filter @bingelog/api dev

web: ## Lance le front Vite en dev (env depuis .env)
	@$(LOADENV); pnpm --filter @bingelog/web dev

dev: db ## DB (Docker) + API + front en parallèle
	@$(LOADENV); pnpm dev

stop: ## Arrête toute la stack Docker
	docker compose down

logs: ## Suit les logs Postgres
	docker compose logs -f postgres
