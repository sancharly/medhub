#!/usr/bin/env bash
# infra/smoke-test.sh
# Validates Docker Compose configuration and documents runtime security checks.
# Run after `docker compose up -d` to confirm topology is correct.
#
# SR-008: Data in transit must be encrypted (TLS 1.2+, HTTPS redirect, HSTS)
# SR-016: PHI at rest must be encrypted (object-store SSE-S3 AES256)
# SR-040: object store has no console or admin option
# SR-041: every image MedHub builds runs as a non-root user (section 11)
# SR-023 AC 8: the application connects as the runtime role, which cannot alter audit_log (section 12)
# PRB-061: the Celery worker and beat run (sections 11 and 12)
# SR-041 AC 5: the object store's SSE key is its own value and reaches only the store (section 12)
# SR-041 AC 7: Redis refuses commands without its password and only its three clients reach it (section 10b)
# SR-042 AC 6: the 21st failed sign-in from one client address is refused with 429, another address is not
#   (section 16, opt-in with SMOKE_LOGIN_LIMIT=1, never on production)

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
COMPOSE_FILE="$SCRIPT_DIR/docker-compose.yml"

# Ensure a .env file exists for docker compose to parse
ENV_FILE="$SCRIPT_DIR/.env"
if [ ! -f "$ENV_FILE" ]; then
    echo "INFO: No infra/.env found — copying .env.example with throwaway secrets for validation only."
    # The template holds no value for a secret and Compose refuses an unset one (SR-041 AC 2), so
    # fill the secret settings with throwaway values: this file only lets `compose config` parse.
    awk -F= '
        $1 == "POSTGRES_PASSWORD" || $1 == "DATABASE_URL" || $1 == "DATABASE_OWNER_URL" \
            || $1 == "REDIS_PASSWORD" \
            || $1 == "AT_REST_ENCRYPTION_KEY" || $1 == "AT_REST_ENCRYPTION_KEY_ID" \
            || $1 == "OBJECT_STORE_SSE_KEY" \
            || $1 == "OBJECT_STORE_ACCESS_KEY" || $1 == "OBJECT_STORE_SECRET_KEY" \
            { print $1 "=throwaway-" tolower($1); next }
        $1 == "CLINIC_TIME_ZONE" { print $1 "=Europe/Madrid"; next }
        { print }' "$SCRIPT_DIR/.env.example" > "$ENV_FILE"
    CLEANUP_ENV=1
else
    CLEANUP_ENV=0
fi
cleanup() { [ "$CLEANUP_ENV" -eq 1 ] && rm -f "$ENV_FILE"; }
trap cleanup EXIT
PASS=0
FAIL=0

check() {
    local name="$1"
    local result="$2"
    if [ "$result" = "ok" ]; then
        echo "  [PASS] $name"
        ((PASS++)) || true
    else
        echo "  [FAIL] $name: $result"
        ((FAIL++)) || true
    fi
}

echo "=== MedHub Smoke Tests ==="
echo ""

# ── 1. Docker Compose config is valid ───────────────────────────────────────
echo "-- Compose config --"
if docker compose -f "$COMPOSE_FILE" config --quiet 2>/dev/null; then
    check "docker-compose.yml is valid" "ok"
else
    check "docker-compose.yml is valid" "docker compose config failed"
fi

# ── 2. All required services are defined ────────────────────────────────────
echo ""
echo "-- Service topology --"
COMPOSE_SERVICES=$(docker compose -f "$COMPOSE_FILE" config 2>/dev/null | grep -E "^  [a-z]" | sed 's/://g' | tr -d ' ' || true)
for svc in reverse-proxy backend frontend postgres redis object-store celery-worker celery-beat db-migrate; do
    if echo "$COMPOSE_SERVICES" | grep -q "^${svc}$"; then
        check "service '${svc}' defined" "ok"
    else
        check "service '${svc}' defined" "missing from docker-compose.yml"
    fi
done

# ── 3. Only reverse-proxy publishes external ports ──────────────────────────
echo ""
echo "-- Port exposure (SR-008) --"
# Check that only reverse-proxy has 'ports:' in the raw compose file (grep-based).
# The backend, frontend, postgres, redis, object-store, celery-worker use 'expose:' (internal only).
UNEXPECTED_PORTS=0
for svc in backend frontend postgres redis object-store celery-worker celery-beat db-migrate; do
    # Look for ports: under each service block in the compose file
    if grep -A5 "^  ${svc}:" "$COMPOSE_FILE" | grep -q "^\s*ports:"; then
        check "service '${svc}' does NOT publish external ports" "FAIL — has ports: entry"
        ((UNEXPECTED_PORTS++)) || true
    fi
done
if [ "$UNEXPECTED_PORTS" -eq 0 ]; then
    check "only reverse-proxy publishes external ports (SR-008)" "ok"
fi

# ── 4. nginx.conf: HTTP→HTTPS redirect present ──────────────────────────────
echo ""
echo "-- TLS / HTTPS redirect (SR-008) --"
NGINX_CONF="$SCRIPT_DIR/reverse-proxy/nginx.conf"
if grep -q "return 301 https" "$NGINX_CONF" 2>/dev/null; then
    check "HTTP→HTTPS redirect configured" "ok"
else
    check "HTTP→HTTPS redirect configured" "missing 'return 301 https' in nginx.conf"
fi

# ── 5. nginx.conf: HSTS header present ──────────────────────────────────────
if grep -q "Strict-Transport-Security" "$NGINX_CONF" 2>/dev/null; then
    check "HSTS header configured (SR-008)" "ok"
else
    check "HSTS header configured (SR-008)" "missing Strict-Transport-Security in nginx.conf"
fi

# ── 6. nginx.conf: TLS 1.2+ only ────────────────────────────────────────────
if grep -q "TLSv1.2" "$NGINX_CONF" 2>/dev/null; then
    check "TLS 1.2+ enforced (SR-008)" "ok"
else
    check "TLS 1.2+ enforced (SR-008)" "missing ssl_protocols TLSv1.2 in nginx.conf"
fi

# ── 7. Object-store SSE and no console ───────────────────────────────────────
echo ""
echo "-- At-rest encryption (SR-016) --"
if docker compose -f "$COMPOSE_FILE" config 2>/dev/null | grep -q "WEED_S3_SSE_KEY"; then
    check "object-store SSE key configured (SR-022)" "ok"
else
    check "object-store SSE key configured (SR-022)" "WEED_S3_SSE_KEY missing from object-store service"
fi
# Static check on the store's command: no console or admin option (SR-040 AC 1).
STORE_CMD=$(docker compose -f "$COMPOSE_FILE" config --format json 2>/dev/null \
    | python3 -c 'import json,sys; print(" ".join(json.load(sys.stdin)["services"]["object-store"]["command"]))' 2>/dev/null || true)
if [ -n "$STORE_CMD" ] && ! echo "$STORE_CMD" | grep -qiE "console|admin|webdav|sftp|9001"; then
    check "object store has no console or admin option (SR-040 AC 1)" "ok"
else
    check "object store has no console or admin option (SR-040 AC 1)" "command missing or names a console/admin option: $STORE_CMD"
fi

# ── 8. Named volumes defined for persistent data ─────────────────────────────
echo ""
echo "-- Data persistence --"
for vol in postgres_data redis_data object_store_data; do
    if grep -q "^  ${vol}:" "$COMPOSE_FILE"; then
        check "named volume '${vol}' defined" "ok"
    else
        check "named volume '${vol}' defined" "missing"
    fi
done

# ── 9. Migrated schema: login endpoint returns 401 not 500 ──────────────────
# A 401 means the schema exists and the auth layer is active.
# A 500 means the DB is empty (no migrations applied).
# Posts through the reverse proxy: the backend port is not published (PRB-037);
# -k because the development certificate is self-signed.
echo ""
echo "-- Schema migration (SR-001.1, SR-003) --"
if command -v curl >/dev/null 2>&1; then
    LOGIN_STATUS=$(curl -sk -o /dev/null -w "%{http_code}" \
        -X POST https://localhost/api/v1/auth/login \
        -H "Content-Type: application/json" \
        -d '{"email":"smoke@test.invalid","password":"unused"}' 2>/dev/null || true)
    if [ "$LOGIN_STATUS" = "401" ] || [ "$LOGIN_STATUS" = "422" ]; then
        check "POST /auth/login returns non-500 (schema migrated)" "ok"
    elif [ "$LOGIN_STATUS" = "" ]; then
        check "POST /auth/login reachable" "backend not running — skipping (run after docker compose up)"
    else
        check "POST /auth/login returns non-500 (schema migrated)" "got HTTP $LOGIN_STATUS (expected 401/422; 500 = empty schema)"
    fi
else
    echo "  [SKIP] curl not available — schema migration check skipped"
fi

# ── 9b. The DICOM module route is mounted: 401 unauthenticated, not 404 (SR-017 AC 7, TASK-236) ──
# A 404 means the image did not discover the module (PRB-048) so its router was never mounted;
# 401 means the route exists and the auth layer refused the anonymous caller. Through the proxy,
# like check 9: the backend port is not published, and the status comes from curl, not Compose text.
echo ""
echo "-- DICOM module route (SR-017 AC 7) --"
if command -v curl >/dev/null 2>&1; then
    # A fixed UUID: any well-formed id reaches the auth layer, and no python3 is needed to make one.
    STUDY_ID="00000000-0000-4000-8000-000000000000"
    MODULE_STATUS=$(curl -sk -o /dev/null -w "%{http_code}" \
        "https://localhost/api/v1/modules/dicom-viewer/studies/$STUDY_ID" 2>/dev/null || true)
    case "$MODULE_STATUS" in
        401) check "unauthenticated GET /modules/dicom-viewer/studies/<uuid> returns 401" "ok" ;;
        404) check "unauthenticated GET /modules/dicom-viewer/studies/<uuid> returns 401" "module route not mounted (404): the backend did not discover the dicom-viewer module" ;;
        *) check "unauthenticated GET /modules/dicom-viewer/studies/<uuid> returns 401" "got HTTP '${MODULE_STATUS}' (expected 401)" ;;
    esac
else
    echo "  [SKIP] curl not available — DICOM module route check skipped"
fi

# ── 10. Object-store network isolation (SR-040 AC 3, AC 5) ──────────────────
# Started-stack checks: skipped, with a message, only when no container of the project is running.
# When the stack is up, a missing object-store or backend is a FAIL, not a skip. The stack is the
# Compose project of the shell (COMPOSE_PROJECT_NAME, default `infra`).
# Probe tool per image: reverse-proxy and frontend (nginx:alpine) have no bash, so busybox
# `nc -z`; postgres and redis (Debian), backend and celery-worker (python:slim, Debian) have bash,
# so a /dev/tcp connect. Each probe has a positive control (same tool, a port that must answer)
# so a missing tool cannot pass as "refused".
echo ""
echo "-- Object-store network isolation (SR-040 AC 3, AC 5) --"
compose() { docker compose -f "$COMPOSE_FILE" "$@"; }
# connects SVC TOOL HOST PORT -> exit 0 when the TCP connection opens
connects() {
    local svc="$1" tool="$2" host="$3" port="$4"
    if [ "$tool" = "nc" ]; then
        compose exec -T "$svc" nc -z -w 3 "$host" "$port" >/dev/null 2>&1
    else
        compose exec -T "$svc" timeout 3 bash -c "exec 3<>/dev/tcp/$host/$port" >/dev/null 2>&1
    fi
}
if [ -z "$(compose ps -q 2>/dev/null)" ]; then
    echo "  [SKIP] stack not running — object-store isolation checks skipped (run after docker compose up)"
elif [ -z "$(compose ps -q object-store 2>/dev/null)" ] || [ -z "$(compose ps -q backend 2>/dev/null)" ]; then
    check "object-store and backend are running (needed for the isolation checks)" \
        "stack is up but object-store or backend is not running"
else
    # service:tool:control host:control port. Each control is a connection to another container,
    # so it also proves the probe tool and the service-name resolution work from that container.
    # redis is on the session-store network only (TASK-272): its control is the backend, which is on it too.
    for entry in reverse-proxy:nc:backend:8000 frontend:nc:backend:8000 postgres:bash:backend:8000 \
                 redis:bash:backend:8000 celery-worker:bash:redis:6379; do
        IFS=: read -r svc tool chost cport <<<"$entry"
        if ! connects "$svc" "$tool" "$chost" "$cport"; then
            check "probe tool works in '${svc}' (control $chost:$cport)" "control connection failed"
        elif connects "$svc" "$tool" object-store 8333; then
            check "'${svc}' cannot reach object-store:8333" "connection succeeded"
        else
            check "'${svc}' cannot reach object-store:8333" "ok"
        fi
    done
    if connects backend bash object-store 8333; then
        check "'backend' reaches object-store:8333" "ok"
    else
        check "'backend' reaches object-store:8333" "connection failed"
    fi
    ROUND_TRIP=$(compose exec -T backend python -c '
import io
from app.core.object_storage import ObjectStorageClient
c = ObjectStorageClient()
k = "smoke/network-isolation.txt"
c.put_object(k, io.BytesIO(b"smoke"), 5, "text/plain")
try:
    assert c.get_object(k) == b"smoke"
finally:
    c.delete_object(k)
print("ok")' 2>&1 | tail -1)
    check "'backend' stores and reads back an object" "$([ "$ROUND_TRIP" = ok ] && echo ok || echo "$ROUND_TRIP")"
    STORE_ID=$(compose ps -q object-store)
    if [ -z "$STORE_ID" ] || ! STORE_BINDINGS=$(docker inspect "$STORE_ID" --format '{{json .NetworkSettings.Ports}} {{json .HostConfig.PortBindings}}' 2>&1); then
        check "object-store publishes no host port" "docker inspect failed"
    elif printf '%s' "$STORE_BINDINGS" | grep -q HostPort; then
        check "object-store publishes no host port" "published: $STORE_BINDINGS"
    else
        check "object-store publishes no host port" "ok"
    fi
fi

# ── 10b. Session store: password and network (SR-041 AC 7, PRB-126) ─────────
# Started-stack checks. The password is read from the redis container into a file (mode 600) and is
# never printed or placed on a command line; the unauthenticated probes drop REDISCLI_AUTH.
# 1. an unauthenticated PING and SET are refused with NOAUTH (in the redis container, and from the
#    backend container over the network, so a client on the session-store network gets no more);
# 2. the proxy, the frontend, the database and the object store cannot open a connection to
#    redis:6379, each with a positive control (a port that must answer from the same container);
# 3. the backend, the worker and beat can; the backend's own client writes and reads a key;
# 4. the password is in no process argument of any service that holds it (/proc/*/cmdline and
#    `docker top`), and its file in the redis container is mode 600.
echo ""
echo "-- Session store (SR-041 AC 7) --"
if [ -z "$(compose ps -q redis 2>/dev/null)" ] || [ -z "$(compose ps -q backend 2>/dev/null)" ]; then
    echo "  [SKIP] redis or backend not running — session store checks skipped (run after docker compose up)"
else
    REDIS_ANON=$(compose exec -T redis env -u REDISCLI_AUTH redis-cli ping 2>&1 | tr -d '\r')
    case "$REDIS_ANON" in
        NOAUTH*) check "an unauthenticated PING is refused with NOAUTH" "ok" ;;
        *) check "an unauthenticated PING is refused with NOAUTH" "got '${REDIS_ANON}'" ;;
    esac
    REDIS_ANON_SET=$(compose exec -T redis env -u REDISCLI_AUTH redis-cli set session:probe forged 2>&1 | tr -d '\r')
    case "$REDIS_ANON_SET" in
        NOAUTH*) check "an unauthenticated SET session:probe is refused with NOAUTH" "ok" ;;
        *) check "an unauthenticated SET session:probe is refused with NOAUTH" "got '${REDIS_ANON_SET}'" ;;
    esac
    # Raw protocol, so the answer does not depend on the client library: the server's own error code.
    NET_ANON=$(compose exec -T backend python -c '
import socket
s = socket.create_connection(("redis", 6379), timeout=5)
s.sendall(b"*3\r\n$3\r\nSET\r\n$13\r\nsession:probe\r\n$6\r\nforged\r\n")
print(s.recv(200).decode().split()[0])' 2>&1 | tail -1 | tr -d '\r')
    [ "$NET_ANON" = "-NOAUTH" ] && check "an unauthenticated SET over the network (from the backend container) is refused with NOAUTH" "ok" \
        || check "an unauthenticated SET over the network (from the backend container) is refused with NOAUTH" "got '${NET_ANON}'"
    for entry in reverse-proxy:nc:backend:8000 frontend:nc:backend:8000 postgres:bash:backend:8000 \
                 object-store:nc:127.0.0.1:8333; do
        IFS=: read -r svc tool chost cport <<<"$entry"
        if ! connects "$svc" "$tool" "$chost" "$cport"; then
            check "probe tool works in '${svc}' (control $chost:$cport)" "control connection failed"
        elif connects "$svc" "$tool" redis 6379; then
            check "'${svc}' cannot reach redis:6379" "connection succeeded"
        else
            check "'${svc}' cannot reach redis:6379" "ok"
        fi
    done
    for svc in backend celery-worker celery-beat; do
        if connects "$svc" bash redis 6379; then
            check "'${svc}' reaches redis:6379" "ok"
        else
            check "'${svc}' reaches redis:6379" "connection failed"
        fi
    done
    KEY_ROUND_TRIP=$(compose exec -T backend python -c '
from app.api.deps import get_redis
r = get_redis()
r.set("smoke:session-store", b"ok", ex=30)
try:
    assert r.get("smoke:session-store") == b"ok"
finally:
    r.delete("smoke:session-store")
print("ok")' 2>&1 | tail -1 | tr -d '\r')
    check "'backend' writes and reads a key with the password from REDIS_URL" "$([ "$KEY_ROUND_TRIP" = ok ] && echo ok || echo "$KEY_ROUND_TRIP")"
    REDIS_PW_FILE=$(mktemp)
    chmod 600 "$REDIS_PW_FILE"
    compose exec -T redis printenv REDISCLI_AUTH 2>/dev/null | tr -d '\r\n' > "$REDIS_PW_FILE"
    if [ ! -s "$REDIS_PW_FILE" ]; then
        check "the Redis password can be read from the redis container" "empty or unreadable"
    else
        MODE=$(compose exec -T redis stat -c %a /run/redis-auth/redis.conf 2>/dev/null | tr -d '\r\n')
        [ "$MODE" = "600" ] && check "the Redis configuration file is mode 600" "ok" \
            || check "the Redis configuration file is mode 600" "mode '${MODE}'"
        for svc in redis backend celery-worker celery-beat; do
            CID=$(compose ps -q "$svc" 2>/dev/null | head -n 1)
            # Every process of the container: /proc/<pid>/cmdline with NUL as separator, and `docker top`.
            ARGS_FILE=$(mktemp)
            chmod 600 "$ARGS_FILE"
            compose exec -T "$svc" sh -c 'for f in /proc/[0-9]*/cmdline; do tr "\0" " " < "$f"; echo; done' > "$ARGS_FILE" 2>/dev/null
            docker top "$CID" >> "$ARGS_FILE" 2>/dev/null
            if ! grep -q . "$ARGS_FILE"; then
                check "'${svc}' process arguments can be read" "empty"
            elif grep -qaF -f "$REDIS_PW_FILE" "$ARGS_FILE"; then
                check "the Redis password is in no process argument of '${svc}'" "found in a command line"
            else
                check "the Redis password is in no process argument of '${svc}'" "ok"
            fi
            rm -f "$ARGS_FILE"
        done
    fi
    rm -f "$REDIS_PW_FILE"
fi

# ── 11. Non-root containers (SR-041 AC 1, AC 6) ─────────────────────────────
# Every image MedHub builds (each Compose service with a `build:` section, so a new one is
# covered by itself): the image configuration `Config.User` is set and is not root or 0, and the
# main process (PID 1) of each running one has a UID other than 0. Skipped, with a message, only
# when no container of the project exists; a missing container of a built service is a FAIL.
# A built service that is not running and whose restart policy is not "no" is a FAIL (a crash loop
# must not pass as "nothing to check"); one-shot services (restart "no") are skipped when stopped.
# PID 1 is the real process: the entrypoint ends with `exec "$@"`, so for `celery-worker` and
# `celery-beat` it is Celery itself (PRB-061), and its command line is checked in section 12.
echo ""
echo "-- Non-root containers (SR-041 AC 1, AC 6) --"
non_root_user() {  # USER[:GROUP] -> exit 0 when it names a user other than root / UID 0
    local u="${1%%:*}"
    [ -n "$u" ] && [ "$u" != "root" ] && [ "$u" != "0" ]
}
if [ -z "$(compose ps -aq 2>/dev/null)" ]; then
    echo "  [SKIP] stack not running — non-root checks skipped (run after docker compose up)"
else
    BUILT=$(compose config --format json 2>/dev/null | python3 -c '
import json, sys
services = json.load(sys.stdin)["services"]
print(" ".join(sorted(n for n, s in services.items() if "build" in s)))' 2>/dev/null || true)
    if [ -z "$BUILT" ]; then
        check "built services found in the Compose file" "none listed"
    fi
    for svc in $BUILT; do
        CID=$(compose ps -aq "$svc" 2>/dev/null | head -n 1)
        if [ -z "$CID" ]; then
            check "'${svc}' (built image) has a container" "no container; run docker compose up first"
            continue
        fi
        IMAGE_USER=$(docker inspect "$(docker inspect --format '{{.Image}}' "$CID")" --format '{{.Config.User}}' 2>/dev/null || true)
        if non_root_user "$IMAGE_USER"; then
            check "'${svc}' image Config.User is non-root (SR-041 AC 1)" "ok"
        else
            check "'${svc}' image Config.User is non-root (SR-041 AC 1)" "Config.User is '${IMAGE_USER}'"
        fi
        if [ "$(docker inspect --format '{{.State.Status}}' "$CID" 2>/dev/null)" = "running" ]; then
            PID1_UID=$(compose exec -T "$svc" sed -n 's/^Uid:[[:space:]]*\([0-9]*\).*/\1/p' /proc/1/status 2>/dev/null | tr -d '\r')
            EXEC_UID=$(compose exec -T "$svc" id -u 2>/dev/null | tr -d '\r')
            for pair in "PID 1:$PID1_UID" "id -u:$EXEC_UID"; do
                what="${pair%%:*}"; uid="${pair#*:}"
                case "$uid" in
                    ''|*[!0-9]*) check "'${svc}' ${what} UID is non-root (SR-041 AC 6)" "could not read a UID (got '${uid}')" ;;
                    0)           check "'${svc}' ${what} UID is non-root (SR-041 AC 6)" "UID is 0" ;;
                    *)           check "'${svc}' ${what} UID is non-root (SR-041 AC 6)" "ok" ;;
                esac
            done
        else
            POLICY=$(docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' "$CID" 2>/dev/null || true)
            if [ -n "$POLICY" ] && [ "$POLICY" != "no" ]; then
                check "'${svc}' is running (restart: ${POLICY})" "not running (state: $(docker inspect --format '{{.State.Status}}' "$CID" 2>/dev/null))"
            fi
        fi
    done
    # The single-page app is served through the proxy from the frontend on 8080.
    if command -v curl >/dev/null 2>&1; then
        SPA_BODY=$(mktemp)
        SPA_STATUS=$(curl -sk -o "$SPA_BODY" -w "%{http_code}" https://localhost/ 2>/dev/null || true)
        if [ "$SPA_STATUS" = "200" ] && grep -q 'id="root"' "$SPA_BODY"; then
            check "the SPA index is served through the reverse proxy (200)" "ok"
        else
            check "the SPA index is served through the reverse proxy (200)" "got HTTP '${SPA_STATUS}' or no app root in the body"
        fi
        rm -f "$SPA_BODY"
    else
        echo "  [SKIP] curl not available — SPA check skipped"
    fi
fi

# ── 12. Database roles and background processes (SR-023 AC 8, SR-041 AC 2, PRB-061) ──────────
# Started-stack checks, run from inside the containers with the credentials they hold. The
# backend must be connected as the runtime role (not the owner, not a superuser), the role must be
# refused UPDATE/DELETE/TRUNCATE on audit_log with SQLSTATE 42501 and refused SET ROLE to any other
# role, no container but db-migrate may hold the owner URL, and db-migrate must have exited 0.
# The worker must answer a Celery ping, and beat must run with the retention task scheduled.
echo ""
echo "-- Database roles and background processes (SR-023 AC 8, PRB-061) --"
if [ -z "$(compose ps -q backend 2>/dev/null)" ]; then
    echo "  [SKIP] stack not running — database role checks skipped (run after docker compose up)"
else
    MIGRATE_CID=$(compose ps -aq db-migrate 2>/dev/null | head -n 1)
    if [ -n "$MIGRATE_CID" ] && [ "$(docker inspect --format '{{.State.Status}} {{.State.ExitCode}}' "$MIGRATE_CID" 2>/dev/null)" = "exited 0" ]; then
        check "db-migrate ran once and exited 0" "ok"
    else
        check "db-migrate ran once and exited 0" "state: $(docker inspect --format '{{.State.Status}} {{.State.ExitCode}}' "$MIGRATE_CID" 2>&1)"
    fi
    # The database is at the head revision of this tree (PRB-062): a db-migrate that ran an old
    # image exits 0 and leaves new migrations (such as the field conversion of 0010) undone.
    HEAD_REV=$(bash "$SCRIPT_DIR/alembic-head.sh" "$SCRIPT_DIR/../backend/app/db/alembic/versions" 2>&1)
    HEAD_OK=$?
    DB_REV=$(compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT version_num FROM alembic_version"' 2>/dev/null | tr -d '\r\n')
    if [ "$HEAD_OK" -ne 0 ]; then
        check "the database is at the head migration" "the head revision of this tree could not be determined: $HEAD_REV"
    elif [ "$DB_REV" = "$HEAD_REV" ]; then
        check "the database is at the head migration ($HEAD_REV)" "ok"
    else
        check "the database is at the head migration" "database at '${DB_REV}', this tree's head is '${HEAD_REV}' (run: docker compose -f infra/docker-compose.yml up --build --exit-code-from db-migrate db-migrate)"
    fi
    # The owner (superuser) password must reach no container but postgres (SR-041 AC 2, PRB-007).
    # Value-based: read it from the postgres container and look for it, without printing it, in
    # the environment of every other running container (/proc/1/environ and the image/Compose
    # Config.Env). A name-only check missed env_file passing POSTGRES_PASSWORD (TASK-191 round 2).
    OWNER_PW_FILE=$(mktemp)
    chmod 600 "$OWNER_PW_FILE"
    compose exec -T postgres printenv POSTGRES_PASSWORD 2>/dev/null | tr -d '\r\n' > "$OWNER_PW_FILE"
    POSTGRES_CID=$(compose ps -q postgres 2>/dev/null | head -n 1)
    if [ ! -s "$OWNER_PW_FILE" ]; then
        check "the owner password can be read from the postgres container" "empty or unreadable"
    else
        for CID in $(compose ps -q 2>/dev/null); do
            [ "$CID" = "$POSTGRES_CID" ] && continue
            [ "$(docker inspect --format '{{.State.Status}}' "$CID" 2>/dev/null)" = "running" ] || continue
            NAME=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' "$CID" 2>/dev/null)
            ENV_DUMP=$(mktemp)
            chmod 600 "$ENV_DUMP"
            # /proc/1/environ is readable only by PID 1's own user (root lacks CAP_SYS_PTRACE).
            PID1_USER=$(docker exec "$CID" sed -n 's/^Uid:[[:space:]]*\([0-9]*\).*/\1/p' /proc/1/status 2>/dev/null | tr -d '\r')
            if [ -z "$PID1_USER" ] || ! docker exec -u "$PID1_USER" "$CID" cat /proc/1/environ > "$ENV_DUMP" 2>/dev/null; then
                check "'${NAME}' holds no owner credential (SR-041 AC 2)" "could not read /proc/1/environ"
            else
                docker inspect --format '{{json .Config.Env}}' "$CID" >> "$ENV_DUMP" 2>/dev/null
                if grep -qaF -f "$OWNER_PW_FILE" "$ENV_DUMP"; then
                    check "'${NAME}' holds no owner credential (SR-041 AC 2)" "the owner password is in its environment"
                else
                    check "'${NAME}' holds no owner credential (SR-041 AC 2)" "ok"
                fi
            fi
            rm -f "$ENV_DUMP"
        done
    fi
    rm -f "$OWNER_PW_FILE"
    # The object store's SSE key must reach no other running container and must not be the field
    # key (SR-041 AC 5, ADR-0018). Value-based, like the owner check: the key is read from the store,
    # the field key from the backend, and neither is printed. The store must not hold the field key.
    SSE_FILE=$(mktemp)
    FIELD_FILE=$(mktemp)
    chmod 600 "$SSE_FILE" "$FIELD_FILE"
    compose exec -T object-store printenv WEED_S3_SSE_KEY 2>/dev/null | tr -d '\r\n' > "$SSE_FILE"
    compose exec -T backend printenv AT_REST_ENCRYPTION_KEY 2>/dev/null | tr -d '\r\n' > "$FIELD_FILE"
    STORE_CID=$(compose ps -q object-store 2>/dev/null | head -n 1)
    if [ ! -s "$SSE_FILE" ] || [ ! -s "$FIELD_FILE" ]; then
        check "the SSE key and the field key can be read from their containers" "empty or unreadable"
    else
        if cmp -s "$SSE_FILE" "$FIELD_FILE"; then
            check "the object-store SSE key differs from the field key (SR-041 AC 5)" "the two values are equal"
        else
            check "the object-store SSE key differs from the field key (SR-041 AC 5)" "ok"
        fi
        for CID in $(compose ps -q 2>/dev/null); do
            [ "$(docker inspect --format '{{.State.Status}}' "$CID" 2>/dev/null)" = "running" ] || continue
            NAME=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' "$CID" 2>/dev/null)
            ENV_DUMP=$(mktemp)
            chmod 600 "$ENV_DUMP"
            PID1_USER=$(docker exec "$CID" sed -n 's/^Uid:[[:space:]]*\([0-9]*\).*/\1/p' /proc/1/status 2>/dev/null | tr -d '\r')
            if [ -z "$PID1_USER" ] || ! docker exec -u "$PID1_USER" "$CID" cat /proc/1/environ > "$ENV_DUMP" 2>/dev/null; then
                check "'${NAME}' holds the right encryption key (SR-041 AC 5)" "could not read /proc/1/environ"
            else
                docker inspect --format '{{json .Config.Env}}' "$CID" >> "$ENV_DUMP" 2>/dev/null
                if [ "$CID" = "$STORE_CID" ]; then
                    if grep -qaF -f "$FIELD_FILE" "$ENV_DUMP"; then
                        check "'${NAME}' holds the right encryption key (SR-041 AC 5)" "the field-encryption key is in its environment"
                    else
                        check "'${NAME}' holds the right encryption key (SR-041 AC 5)" "ok"
                    fi
                elif grep -qaF -f "$SSE_FILE" "$ENV_DUMP"; then
                    check "'${NAME}' holds the right encryption key (SR-041 AC 5)" "the object-store SSE key is in its environment"
                else
                    check "'${NAME}' holds the right encryption key (SR-041 AC 5)" "ok"
                fi
            fi
            rm -f "$ENV_DUMP"
        done
    fi
    rm -f "$SSE_FILE" "$FIELD_FILE"
    # The store must hold every attachment the database knows (SR-041 AC 6, RISK-007): a store on a
    # wrong or empty volume starts, passes its initialiser and answers 500 for every download, so
    # compare the number of objects in the bucket with the number of attachment rows. Counts only;
    # no key name is printed.
    ROWS=$(compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT count(*) FROM attachment"' 2>/dev/null | tr -d '\r\n')
    OBJECTS=$(compose exec -T backend python -c '
import os, boto3
s3 = boto3.client("s3", endpoint_url=os.environ["OBJECT_STORE_ENDPOINT"],
                  aws_access_key_id=os.environ["OBJECT_STORE_ACCESS_KEY"],
                  aws_secret_access_key=os.environ["OBJECT_STORE_SECRET_KEY"], region_name="us-east-1")
pages = s3.get_paginator("list_objects_v2").paginate(Bucket=os.environ["OBJECT_STORE_BUCKET"])
print(sum(p.get("KeyCount", 0) for p in pages))' 2>/dev/null | tr -d '\r\n')
    if ! [[ "$ROWS" =~ ^[0-9]+$ && "$OBJECTS" =~ ^[0-9]+$ ]]; then
        check "the object store holds every attachment (SR-041 AC 6)" "could not count (rows='${ROWS}', objects='${OBJECTS}')"
    elif [ "$OBJECTS" -ge "$ROWS" ]; then
        check "the object store holds every attachment (SR-041 AC 6)" "ok"
    else
        check "the object store holds every attachment (SR-041 AC 6)" "the database has ${ROWS} attachment rows, the bucket ${OBJECTS} objects (wrong or empty OBJECT_STORE_VOLUME?)"
    fi
    # Exactly one beat: a second one would send every scheduled task twice (round 2).
    BEATS=0
    for CID in $(compose ps -q celery-beat 2>/dev/null); do
        [ "$(docker inspect --format '{{.State.Status}}' "$CID" 2>/dev/null)" = "running" ] && BEATS=$((BEATS + 1))
    done
    if [ "$BEATS" -eq 1 ]; then
        check "exactly one celery-beat container is running" "ok"
    else
        check "exactly one celery-beat container is running" "$BEATS running"
    fi
    # Prints one `name=value` line per fact; the URL is read from the container, never printed.
    ROLE_FACTS=$(compose exec -T backend python -c '
import os
import psycopg2
from psycopg2 import errors

url = os.environ["DATABASE_URL"]


def refused(statement):
    conn = psycopg2.connect(url)
    try:
        with conn.cursor() as cur:
            cur.execute(statement)
        return "executed"
    except errors.InsufficientPrivilege as exc:
        return exc.pgcode
    finally:
        conn.rollback()
        conn.close()


conn = psycopg2.connect(url)
with conn.cursor() as cur:
    cur.execute("SELECT current_user, rolsuper FROM pg_roles WHERE rolname = current_user")
    user, is_super = cur.fetchone()
    cur.execute("SELECT count(*) FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member WHERE r.rolname = current_user")
    members = cur.fetchone()[0]
    cur.execute("SELECT rolname FROM pg_roles WHERE rolname <> current_user AND rolname !~ %s", ("^pg_",))
    others = [r[0] for r in cur.fetchall()]
conn.close()
print("user=" + user)
print("super=" + str(is_super))
print("members=" + str(members))
print("update=" + refused("UPDATE audit_log SET action = action WHERE false"))
print("delete=" + refused("DELETE FROM audit_log WHERE false"))
print("truncate=" + refused("TRUNCATE audit_log"))
print("setrole=" + ",".join(sorted({refused("SET ROLE \"" + r + "\"") for r in others}) or ["none"]))
' 2>&1 | tr -d '\r')
    fact() { printf '%s\n' "$ROLE_FACTS" | sed -n "s/^$1=//p" | head -n 1; }
    EXPECTED_USER=$(compose exec -T backend python -c 'import os; from urllib.parse import urlsplit; print(urlsplit(os.environ["DATABASE_URL"]).username)' 2>/dev/null | tr -d '\r')
    if [ -n "$(fact user)" ] && [ "$(fact user)" = "$EXPECTED_USER" ] && [ "$(fact super)" = "False" ] \
        && [ "$(fact user)" != "$(compose exec -T postgres printenv POSTGRES_USER 2>/dev/null | tr -d '\r')" ]; then
        check "'backend' is connected as the runtime role, not the owner or a superuser" "ok"
    else
        check "'backend' is connected as the runtime role, not the owner or a superuser" "user='$(fact user)' superuser='$(fact super)'"
    fi
    for stmt in update delete truncate; do
        if [ "$(fact $stmt)" = "42501" ]; then
            check "runtime role: ${stmt} on audit_log fails with 42501 (SR-023 AC 8)" "ok"
        else
            check "runtime role: ${stmt} on audit_log fails with 42501 (SR-023 AC 8)" "got '$(fact $stmt)'"
        fi
    done
    if [ "$(fact setrole)" = "42501" ]; then
        check "runtime role: SET ROLE to any other role fails with 42501" "ok"
    else
        check "runtime role: SET ROLE to any other role fails with 42501" "got '$(fact setrole)'"
    fi
    if [ "$(fact members)" = "0" ]; then
        check "runtime role has no row in pg_auth_members" "ok"
    else
        check "runtime role has no row in pg_auth_members" "members='$(fact members)'"
    fi
    # Worker and beat: the container's main process is Celery (PRB-061).
    for entry in celery-worker:worker celery-beat:beat; do
        svc="${entry%%:*}"; sub="${entry#*:}"
        CMDLINE=$(compose exec -T "$svc" sh -c 'tr "\0" " " < /proc/1/cmdline' 2>/dev/null | tr -d '\r')
        case "$CMDLINE" in
            *celery*" $sub "*|*celery*" $sub") check "'${svc}' runs Celery ${sub} as its main process" "ok" ;;
            *) check "'${svc}' runs Celery ${sub} as its main process" "main process is '${CMDLINE}'" ;;
        esac
    done
    PING=$(compose exec -T celery-worker celery -A app.workers.celery_app inspect ping 2>&1 | tr -d '\r')
    if printf '%s' "$PING" | grep -q "pong"; then
        check "the Celery worker answers 'inspect ping'" "ok"
    else
        check "the Celery worker answers 'inspect ping'" "$(printf '%s' "$PING" | tail -n 1)"
    fi
    SCHEDULE=$(compose exec -T celery-beat python -c 'from app.workers.celery_app import celery_app; print(sorted(celery_app.conf.beat_schedule))' 2>&1 | tail -n 1 | tr -d '\r')
    if printf '%s' "$SCHEDULE" | grep -q "erase-expired-anonymized-datasets"; then
        check "the retention sweep is in the beat schedule" "ok"
    else
        check "the retention sweep is in the beat schedule" "schedule: $SCHEDULE"
    fi
    if compose logs celery-beat 2>/dev/null | grep -q "beat: Starting"; then
        check "celery-beat logged 'beat: Starting'" "ok"
    else
        check "celery-beat logged 'beat: Starting'" "no start line in the log"
    fi
fi

# ── 14. Activation token in logs (SR-043 AC 4, PRB-068) ──────────────────────
# Non-destructive. Seven requests carry a random marker (three token forms and four case variants); the activation
# page must send no Referer; no service log may then contain the marker. Skipped only when the
# stack is not running; the full pass criterion is infra/log-secrets-check.sh (destructive).
echo ""
echo "-- Activation token in logs (SR-043 AC 4) --"
if [ -z "$(compose ps -q reverse-proxy 2>/dev/null)" ] || ! command -v curl >/dev/null 2>&1; then
    echo "  [SKIP] stack not running or curl missing — activation token log check skipped"
else
    MARKER="SMOKE$(python3 -c 'import secrets; print(secrets.token_hex(12))')"
    curl -sk -o /dev/null "https://localhost/api/v1/activation/$MARKER" 2>/dev/null || true
    PAGE_HEADERS=$(curl -sk -D - -o /dev/null "https://localhost/activation/$MARKER" 2>/dev/null | tr -d '\r')
    curl -sk -o /dev/null "https://localhost/activate?token=$MARKER" 2>/dev/null || true
    # TASK-207: the matching ignores case (React Router does), so every case variant is covered.
    VARIANT_HEADERS=$(curl -sk -D - -o /dev/null "https://localhost/ACTIVATION/$MARKER" 2>/dev/null | tr -d '\r')
    VARIANT_HEADERS="$VARIANT_HEADERS
$(curl -sk -D - -o /dev/null "https://localhost/Activation/$MARKER" 2>/dev/null | tr -d '\r')"
    curl -sk -o /dev/null "https://localhost/API/V1/ACTIVATION/$MARKER" 2>/dev/null || true
    curl -sk -o /dev/null "https://localhost/api/v1/Activation/$MARKER" 2>/dev/null || true
    sleep 1
    if printf '%s' "$PAGE_HEADERS" | grep -qi '^referrer-policy: no-referrer$'; then
        check "the activation page answers Referrer-Policy: no-referrer" "ok"
    else
        check "the activation page answers Referrer-Policy: no-referrer" "header missing"
    fi
    VARIANT_POLICIES=$(printf '%s\n' "$VARIANT_HEADERS" | grep -ci '^referrer-policy: no-referrer$' || true)
    if [ "$VARIANT_POLICIES" = "2" ]; then
        check "the /ACTIVATION/ and /Activation/ page variants answer Referrer-Policy: no-referrer" "ok"
    else
        check "the /ACTIVATION/ and /Activation/ page variants answer Referrer-Policy: no-referrer" "header on $VARIANT_POLICIES of 2"
    fi
    MATCHES=$(compose logs --no-color 2>&1 | grep -cF "$MARKER" || true)
    if [ "$MATCHES" = "0" ]; then
        check "no service log contains the activation token marker" "ok"
    else
        check "no service log contains the activation token marker" "$MATCHES log line(s) contain it"
    fi
fi

# ── 15. SPA security headers (SR-031 AC 2 and AC 4, PRB-097, PRB-098, TASK-247) ─
# Exactly one Content-Security-Policy (the one in the proxy config) and exactly one Referrer-Policy on
# the SPA document, a hashed asset, the activation page and nginx's own over-limit refusal; the API keeps
# its own pair. Skipped only when the stack is not running.
echo ""
echo "-- SPA security headers (SR-031 AC 2, AC 4) --"
if [ -z "$(compose ps -q reverse-proxy 2>/dev/null)" ] || ! command -v curl >/dev/null 2>&1; then
    echo "  [SKIP] stack not running or curl missing — SPA header check skipped"
else
    EXPECTED_CSP=$(sed -n 's/^ *add_header Content-Security-Policy "\(.*\)" always;$/\1/p' "$(dirname "$0")/reverse-proxy/nginx.conf" | sort -u)
    ASSET=$(curl -sk https://localhost/ 2>/dev/null | grep -o '/assets/[^"]*\.js' | head -n 1)
    # header_check <label> <url> <expected CSP or -> <expected Referrer-Policy> [curl args]
    header_check() {
        local label="$1" url="$2" csp="$3" rp="$4"; shift 4
        local headers n_csp n_rp got_csp got_rp
        headers=$(curl -sk -D - -o /dev/null "$@" "$url" 2>/dev/null | tr -d '\r')
        n_csp=$(printf '%s\n' "$headers" | grep -ci '^content-security-policy:' || true)
        n_rp=$(printf '%s\n' "$headers" | grep -ci '^referrer-policy:' || true)
        got_csp=$(printf '%s\n' "$headers" | sed -n 's/^[Cc]ontent-[Ss]ecurity-[Pp]olicy: //p')
        got_rp=$(printf '%s\n' "$headers" | sed -n 's/^[Rr]eferrer-[Pp]olicy: //p')
        if [ "$csp" = "-" ]; then
            check "$label: one Content-Security-Policy" "$([ "$n_csp" = "1" ] && echo ok || echo "$n_csp headers")"
        else
            check "$label: one Content-Security-Policy, the proxy's policy" "$([ "$n_csp" = "1" ] && [ "$got_csp" = "$csp" ] && echo ok || echo "$n_csp headers, value '$got_csp'")"
        fi
        check "$label: one Referrer-Policy '$rp'" "$([ "$n_rp" = "1" ] && [ "$got_rp" = "$rp" ] && echo ok || echo "$n_rp headers, value '$got_rp'")"
    }
    if [ -z "$EXPECTED_CSP" ] || [ "$(printf '%s\n' "$EXPECTED_CSP" | wc -l | tr -d ' ')" != "1" ]; then
        check "the proxy config holds exactly one distinct SPA policy" "found: '$EXPECTED_CSP'"
    else
        header_check "GET /" "https://localhost/" "$EXPECTED_CSP" "strict-origin-when-cross-origin"
        if [ -n "$ASSET" ]; then
            header_check "GET $ASSET" "https://localhost$ASSET" "$EXPECTED_CSP" "strict-origin-when-cross-origin"
        else
            check "the SPA document names a hashed script asset" "none found"
        fi
        header_check "GET /activation/x" "https://localhost/activation/x" "$EXPECTED_CSP" "no-referrer"
        # Over the limit: nginx's own 400, from the declared length alone (no body is sent).
        header_check "over-limit upload 400" "https://localhost/api/v1/attachments" "$EXPECTED_CSP" "strict-origin-when-cross-origin" \
            -X POST -H "Content-Type: application/octet-stream" -H "Content-Length: 160000000" --data-binary "" --max-time 10
        header_check "GET /healthz (the API's own headers)" "https://localhost/healthz" "-" "strict-origin-when-cross-origin"
    fi
fi

# ── 16. Failed sign-ins per client address (SR-042 AC 6, PRB-134, TASK-274) ──
# Opt-in: SMOKE_LOGIN_LIMIT=1, on a throwaway or test stack only. It writes 20 LOGIN_FAILURE rows and
# one LOGIN_RATE_LIMITED row into the append-only audit log and briefly limits two client addresses,
# so it must never run on a production stack (infra/DEPLOY.md). Through the reverse proxy, 20 failed
# sign-ins from this client (names no account that exists) are answered 401 and the 21st 429; a
# sign-in sent from a second client address (the backend container, whose own address the proxy
# forwards) is still evaluated (401). Only the counters of the two addresses the check used are
# removed, before and after it; every other address keeps its limit.
echo ""
echo "-- Failed sign-ins per client address (SR-042 AC 6) --"
if [ "${SMOKE_LOGIN_LIMIT:-}" != "1" ]; then
    echo "  [SKIP] SMOKE_LOGIN_LIMIT=1 not set — sign-in limit check skipped (writes audit rows: not for production)"
elif [ -z "$(compose ps -q reverse-proxy 2>/dev/null)" ] || [ -z "$(compose ps -q backend 2>/dev/null)" ] \
        || ! command -v curl >/dev/null 2>&1; then
    echo "  [SKIP] stack not running or curl missing — sign-in limit check skipped"
else
    LOGIN_MARKER="smoke$(python3 -c 'import secrets; print(secrets.token_hex(6))')"
    # Counters of the form "<address> <count>", one per line.
    login_counters() {
        compose exec -T backend python -c '
from app.api.deps import get_redis
r = get_redis()
for key in sorted(r.scan_iter("rate:login_failed:*")):
    value = r.get(key)
    if value is not None:
        print(key.decode().split(":", 2)[2], value.decode())' 2>/dev/null | tr -d '\r'
    }
    # forget_addresses ADDRESS... -> remove the counter and the refusal mark of these addresses only.
    forget_addresses() {
        compose exec -T -e ADDRESSES="$*" backend python -c '
import os
from app.api.deps import get_redis
r = get_redis()
for address in os.environ["ADDRESSES"].split():
    r.delete("rate:login_failed:" + address, "rate:login_refused:" + address)' >/dev/null 2>&1
    }
    login_from_here() {
        curl -sk -o /dev/null -w '%{http_code}' --max-time 20 -X POST https://localhost/api/v1/auth/login \
            -H 'Content-Type: application/json' \
            -d "{\"email\":\"${LOGIN_MARKER}-$1@example.com\",\"password\":\"Wrong-Horse-Battery-9!\"}" 2>/dev/null
    }
    login_from_other() {
        compose exec -T backend python -c '
import json, ssl, urllib.error, urllib.request
context = ssl.create_default_context()
context.check_hostname = False
context.verify_mode = ssl.CERT_NONE
body = json.dumps({"email": "'"$LOGIN_MARKER"'-other@example.com", "password": "Wrong-Horse-Battery-9!"}).encode()
request = urllib.request.Request("https://reverse-proxy/api/v1/auth/login", data=body, headers={"Content-Type": "application/json"})
try:
    print(urllib.request.urlopen(request, context=context, timeout=20).status)
except urllib.error.HTTPError as error:
    print(error.code)' 2>&1 | tail -n 1 | tr -d '\r'
    }
    # Find the two addresses: one failed sign-in from each, and what changed in Redis is theirs.
    BEFORE=$(login_counters)
    login_from_here probe >/dev/null
    login_from_other >/dev/null
    AFTER=$(login_counters)
    OTHER_ADDR=$(compose exec -T backend python -c 'import socket; print(socket.gethostbyname(socket.gethostname()))' 2>/dev/null | tr -d '\r\n')
    CHANGED=$(printf '%s\n' "$AFTER" | grep -vxF -f <(printf '%s\n' "$BEFORE") || true)
    HOST_ADDR=$(printf '%s\n' "$CHANGED" | awk -v other="$OTHER_ADDR" 'NF && $1 != other { print $1 }')
    if [ -z "$OTHER_ADDR" ] || [ -z "$HOST_ADDR" ] || [ "$(printf '%s\n' "$HOST_ADDR" | wc -l | tr -d ' ')" != "1" ]; then
        check "the two client addresses of the sign-in limit check can be told apart" "other '$OTHER_ADDR', this client '$HOST_ADDR'"
    else
        forget_addresses "$HOST_ADDR" "$OTHER_ADDR"
        EVALUATED=0
        for i in $(seq 1 20); do
            [ "$(login_from_here "$i")" = "401" ] && ((EVALUATED++)) || true
        done
        FIRST_REFUSAL=$(login_from_here 21)
        SECOND_REFUSAL=$(login_from_here 22)
        [ "$EVALUATED" = "20" ] && check "20 failed sign-ins from one client are each answered 401" "ok" \
            || check "20 failed sign-ins from one client are each answered 401" "$EVALUATED of 20"
        [ "$FIRST_REFUSAL" = "429" ] && [ "$SECOND_REFUSAL" = "429" ] \
            && check "the 21st and 22nd failed sign-ins from that client are answered 429" "ok" \
            || check "the 21st and 22nd failed sign-ins from that client are answered 429" "got '$FIRST_REFUSAL' and '$SECOND_REFUSAL'"
        OTHER=$(login_from_other)
        [ "$OTHER" = "401" ] && check "a sign-in from a second client address through the proxy is still evaluated (401)" "ok" \
            || check "a sign-in from a second client address through the proxy is still evaluated (401)" "got '$OTHER'"
        forget_addresses "$HOST_ADDR" "$OTHER_ADDR"
    fi
fi

# ── Summary ──────────────────────────────────────────────────────────────────
echo ""
echo "=== Results: ${PASS} passed, ${FAIL} failed ==="
if [ "$FAIL" -gt 0 ]; then
    exit 1
fi
