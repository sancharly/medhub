FROM python:3.12.15-slim@sha256:cb33f7f771ecec2ef1225cf39b159591a040391bd73e4c01f00fdfc4c47611d2 AS builder
WORKDIR /app
RUN pip install uv==0.13.7
COPY pyproject.toml uv.lock ./
COPY alembic.ini ./
COPY modules/ ./modules/
RUN uv sync --frozen --no-dev --no-editable

FROM python:3.12.15-slim@sha256:cb33f7f771ecec2ef1225cf39b159591a040391bd73e4c01f00fdfc4c47611d2
WORKDIR /app
COPY --from=builder /app/.venv /app/.venv
COPY --from=builder /app/alembic.ini ./
COPY app/ ./app/
# Only the two operator tools ship (PRB-054, TASK-252): an explicit list, so a new file in scripts/
# stays out of the image until someone adds it here. The Docker Build job fails on any other file.
COPY scripts/check_image_modules.py scripts/migrate_object_store.py ./scripts/
COPY entrypoint.sh ./entrypoint.sh
RUN chmod +x entrypoint.sh
RUN groupadd -r medhub && useradd -r -g medhub medhub
USER medhub
ENV PATH="/app/.venv/bin:$PATH"
ENTRYPOINT ["./entrypoint.sh"]
# --forwarded-allow-ips= (empty): the server never rewrites the TCP peer; the application applies
# the trusted-proxy rule once (SR-042, ADR-0019). A Compose `command:` replaces this CMD.
# --no-control-socket: nothing uses the `gunicornc` management interface, and the service user has
# no home to put its socket in, so it logged an ERROR at every start (PRB-041).
CMD ["gunicorn", "-k", "uvicorn.workers.UvicornWorker", "-b", "0.0.0.0:8000", "--forwarded-allow-ips=", "--no-control-socket", "app.main:app"]
