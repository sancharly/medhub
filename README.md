# MedHub

A medical web application built with FastAPI + React.

![CI](https://github.com/sancharly/medhub/actions/workflows/ci.yml/badge.svg)

## Quick Start

### Backend

```bash
cd backend
uv sync
uv run uvicorn app.main:app --reload
# API available at http://localhost:8000
# Docs at http://localhost:8000/api/v1/openapi.json
```

### Frontend

```bash
cd frontend
npm install
npm run dev
# App available at http://localhost:5173
```

### Full stack with Docker Compose

```bash
cp infra/.env.example infra/.env
# Fill in every secret setting (the template holds none) and put a TLS certificate in infra/certs/:
# steps 1 and 2 of infra/DEPLOY.md
docker compose -f infra/docker-compose.yml up -d
# App available at https://localhost (HTTPS via reverse proxy)
# A new installation has no account: create the first system administrator with
docker compose -f infra/docker-compose.yml run --rm backend python -m app.identity.bootstrap_sysadmin
```

See `infra/DEPLOY.md` for the deployment guide, from a new installation to the first login.

## Development

### Backend

```bash
cd backend
uv run ruff check          # lint
uv run black --check .     # format check
uv run mypy app            # type check
uv run pytest              # tests
```

### Frontend

```bash
cd frontend
npm run lint               # ESLint
npm run typecheck          # TypeScript
npm test                   # Vitest
```
