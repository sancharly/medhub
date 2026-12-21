#!/usr/bin/env bash
# Runs one group of the end-to-end specs against a stack started for the group (TASK-255, CR-012).
# The `e2e` job of .github/workflows/ci.yml calls it, and the same script runs by hand, so that CI and a
# local check agree. From the repository root:
#
#   frontend/tests/e2e/run-ci.sh versions    the version of each browser (E2E_PROJECTS), to the report folder
#   frontend/tests/e2e/run-ci.sh production  the production build: the five workflow specs on every browser,
#                                            then `prb113`, then the viewer specs `controls`, `csp` and the
#                                            150-slice cases of `series` (the images are made by generate.py)
#   frontend/tests/e2e/run-ci.sh verify      a `--mode verify` build: `reference` and the 20-slice case of `series`
#   frontend/tests/e2e/run-ci.sh purge       a `--mode verify` build and a 20 s clinical inactivity timeout: `purge`
#   frontend/tests/e2e/run-ci.sh perf        the production build under the normal load of SR-026 AC 9 (TASK-112): the
#                                            load test (50 clients, about 10 requests/s, PERF_DURATION s, default 1200)
#                                            runs beside `perf.pw.ts`, which times the pages of AC 1 and opens the
#                                            150-slice series PERF_SERIES_RUNS times (AC 3). Not run by CI: it wants a
#                                            stack limited to 4 CPU and 8 GB and a machine with nothing else running
#   frontend/tests/e2e/run-ci.sh down        stops the stack and deletes its volumes
#
# The groups are the ones TS-012 TC-012.7 and TS-020 describe. The 150-slice cases of `series` (`ct150`,
# `multiframe`) run on the production build, not on the verify build, as TS-020 TC-020.12 says.
#
# Every group starts its own stack, from nothing (`down -v` first): the project `medhub-e2e`, secrets generated
# for the run (`stack.env`, never committed), a mail sink, the first system administrator made by
# bootstrap-admin.py. Needs Docker, Node, the Playwright browsers installed from the lockfile, and for the
# viewer data `uv sync --frozen` in backend/ (httpx). Settings, all optional:
#   E2E_WORK           work folder (secrets, accounts, mail, results)      default $RUNNER_TEMP/medhub-e2e
#   E2E_PROJECT        Compose project name                                default medhub-e2e
#   E2E_BASE_URL       where the reverse proxy answers                     default https://localhost
#   E2E_PROJECTS       Playwright projects (browsers) to run               default chrome msedge firefox webkit
#   E2E_BUILD          1 builds the images, 0 starts images already built  default 1
#   E2E_COMPOSE_FILES  the Compose files of the stack                      default infra/docker-compose.yml, infra/compose.ci-e2e.yml
#   E2E_PYTHON         Python with httpx for the viewer data               default backend/.venv/bin/python
#   PERF_DURATION, PERF_PROJECT (default chromium), PERF_PAGE_RUNS, PERF_SERIES_RUNS, PERF_PAUSE_MS: group `perf`
# Results (the HTML report of each Playwright run, its traces, the stack logs, the browser versions) are written to
# $E2E_WORK/out, which the job uploads. The credential files are kept in $E2E_WORK/creds, which it does not; the
# traces and the stack logs it does upload can hold the run's throwaway password and object-store access key.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
WORK=${E2E_WORK:-${RUNNER_TEMP:-/tmp}/medhub-e2e}
PROJECT=${E2E_PROJECT:-medhub-e2e}
BROWSERS=${E2E_PROJECTS:-chrome msedge firefox webkit}
BUILD=${E2E_BUILD:-1}
PYTHON=${E2E_PYTHON:-$ROOT/backend/.venv/bin/python}
COMPOSE_FILES=${E2E_COMPOSE_FILES:-"$ROOT/infra/docker-compose.yml $ROOT/infra/compose.ci-e2e.yml"}
OUT=$WORK/out
VERIFY_DIST=$WORK/dist-verify
WORKFLOW_SPECS=(auth.pw.ts profile.pw.ts appointments.pw.ts clinical.pw.ts responsive.pw.ts)

export E2E_MAIL_DIR=$WORK/mail
export E2E_CERTS_DIR=$WORK/certs
export T246_BASE_URL=${E2E_BASE_URL:-https://localhost}
export T246_DIR=$WORK/creds
export T246_OUT=$OUT/viewer
export T111_MAIL_DIR=$E2E_MAIL_DIR
export E2E_CHANNELS=1 # the projects chrome and msedge of playwright.config.ts
# On Linux, Firefox runs headed on a virtual display with Mesa's software GL: without a usable GL its graphics probe
# fails and it blocks WebGL 2 (see playwright.config.ts). xvfb-run starts the display for each command below.
if [ "$(uname)" = Linux ]; then
  export E2E_FIREFOX_HEADED=1
  export LIBGL_ALWAYS_SOFTWARE=1 # Mesa's llvmpipe: the runner has no GPU
  display() { xvfb-run -a --server-args="-screen 0 1280x1024x24" "$@"; }
else
  display() { "$@"; }
fi

compose_args=()
for file in $COMPOSE_FILES; do compose_args+=(-f "$file"); done
dc() { docker compose -p "$PROJECT" "${compose_args[@]}" --env-file "$WORK/stack.env" "$@"; }

# Secrets for the run, written once to a file only the runner reads. Same recipe as the object-store job.
generate_env() {
  [ -f "$WORK/stack.env" ] && return 0
  mkdir -p "$WORK"
  local access_key secret_key field_key sse_key pg app_pw redis_pw
  access_key=$(openssl rand -hex 12)
  secret_key=$(openssl rand -base64 32)
  field_key=$(openssl rand -base64 32 | tr '+/' '-_')
  sse_key=$(openssl rand -base64 32)
  pg=$(openssl rand -hex 24)
  app_pw=$(openssl rand -hex 24)
  redis_pw=$(openssl rand -hex 32)
  for secret in "$access_key" "$secret_key" "$field_key" "$sse_key" "$pg" "$app_pw" "$redis_pw"; do
    echo "::add-mask::$secret"
  done
  (
    umask 077
    {
      echo "ENVIRONMENT=local"
      echo "COMPOSE_PROJECT_NAME=$PROJECT"
      echo "OBJECT_STORE_VOLUME=${PROJECT}_object_store_data"
      echo "OBJECT_STORE_ACCESS_KEY=$access_key"
      echo "OBJECT_STORE_SECRET_KEY=$secret_key"
      echo "OBJECT_STORE_BUCKET=medhub-e2e"
      echo "AT_REST_ENCRYPTION_KEY=$field_key"
      echo "OBJECT_STORE_SSE_KEY=$sse_key"
      echo "AT_REST_ENCRYPTION_KEY_ID=ci"
      echo "CLINIC_TIME_ZONE=Europe/Madrid"
      echo "POSTGRES_PASSWORD=$pg"
      echo "DATABASE_OWNER_URL=postgresql://medhub:$pg@postgres:5432/medhub"
      echo "DATABASE_URL=postgresql://medhub_app:$app_pw@postgres:5432/medhub"
      echo "REDIS_PASSWORD=$redis_pw"
      echo "SMTP_HOST=mail-sink"
      echo "SMTP_PORT=1025"
      echo "SMTP_PASSWORD="
      echo "SMTP_USE_TLS=false"
      echo "SMTP_USE_SSL=false"
      echo "SESSION_COOKIE_SECURE=true"
      echo "PUBLIC_BASE_URL=$T246_BASE_URL"
    } > "$WORK/stack.env"
  )
}

# A self-signed certificate for the reverse proxy, valid for localhost and one day, made for each run: the checkout
# holds none (infra/certs/*.crt and *.key are not tracked) and nothing is read from or written to infra/certs.
make_certificate() {
  rm -rf "$E2E_CERTS_DIR"
  mkdir -p "$E2E_CERTS_DIR"
  cat > "$E2E_CERTS_DIR/openssl.cnf" <<'CNF'
[req]
distinguished_name = dn
x509_extensions = san
prompt = no
[dn]
CN = localhost
[san]
subjectAltName = DNS:localhost,IP:127.0.0.1
CNF
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -config "$E2E_CERTS_DIR/openssl.cnf" \
    -keyout "$E2E_CERTS_DIR/server.key" -out "$E2E_CERTS_DIR/server.crt" 2> /dev/null
  rm "$E2E_CERTS_DIR/openssl.cnf"
}

# A new stack for a group: volumes, accounts and mail of the one before are gone. $1 is the clinical inactivity
# timeout in seconds (a shell variable wins over stack.env in Compose).
start_stack() {
  generate_env
  dc down -v --remove-orphans
  rm -rf "$T246_DIR" "$E2E_MAIL_DIR"
  mkdir -p "$T246_DIR" "$E2E_MAIL_DIR" "$OUT"
  chmod 777 "$E2E_MAIL_DIR" # the sink runs as the image's unprivileged user
  make_certificate
  export SESSION_INACTIVITY_CLINICAL_SECONDS=$1
  if [ "$BUILD" = 1 ]; then dc up -d --build; else dc up -d --no-build --pull never; fi
  local i
  for i in $(seq 1 90); do
    [ "$(curl -sk -o /dev/null -w '%{http_code}' "$T246_BASE_URL/healthz" || true)" = 200 ] && break
    sleep 2
  done
  if [ "$(curl -sk -o /dev/null -w '%{http_code}' "$T246_BASE_URL/healthz" || true)" != 200 ]; then
    echo "the stack did not answer /healthz" >&2
    exit 1
  fi
  python3 "$ROOT/frontend/tests/e2e/bootstrap-admin.py" -- \
    docker compose -p "$PROJECT" "${compose_args[@]}" --env-file "$WORK/stack.env" \
    run --rm backend python -m app.identity.bootstrap_sysadmin
}

# A build made with `--mode verify`, the one that has the read-only hook of cornerstone.ts (TS-020 TC-020.11).
build_verify() {
  [ -f "$VERIFY_DIST/index.html" ] && return 0
  (cd "$ROOT/frontend" && ./node_modules/.bin/vite build --mode verify --outDir "$VERIFY_DIST" --emptyOutDir)
}

use_verify_build() {
  build_verify
  export E2E_VERIFY_DIST=$VERIFY_DIST
  compose_args+=(-f "$ROOT/infra/compose.ci-e2e-verify.yml")
}

# The 150-slice CT series and the 150-frame object of TS-020 TC-020.12, made from the repository (seeded, about a
# second, 151 MB) and linked into T246_DIR/ct150 where series.pw.ts reads series.json.
make_ct150() {
  rm -rf "$WORK/ct150"
  "$PYTHON" "$ROOT/frontend/tests/dicom-reference/generate.py" series "$WORK/ct150" 150 512 --multiframe
  export T246_CT150=$WORK/ct150
  ln -sfn "$WORK/ct150" "$T246_DIR/ct150"
}

# The doctor and the patient of the viewer specs, and the uploads of the reference set (TS-020).
viewer_data() {
  "$PYTHON" "$ROOT/frontend/tests/dicom-reference/make-accounts.py"
  for what in "$@"; do "$PYTHON" "$ROOT/frontend/tests/dicom-reference/upload.py" "$what"; done
}

# playwright <name> <args>: one run of the specs, its report and traces under $OUT. Returns Playwright's code.
playwright() {
  local name=$1
  shift
  (cd "$ROOT/frontend" && E2E_REPORT_DIR="$OUT/report-$name" display ./node_modules/.bin/playwright test \
    -c tests/e2e/playwright.config.ts --output "$OUT/results-$name" "$@")
}

browsers=()
for project in $BROWSERS; do browsers+=(--project "$project"); done

# The stack logs of a group are written whenever the script ends, so that a failed start or bootstrap leaves them too.
write_logs() {
  mkdir -p "$OUT"
  dc logs --no-color > "$OUT/stack-logs-$GROUP.txt" 2>&1 || true
}

finish_group() {
  echo "run-ci.sh $GROUP: exit code $status"
  exit "$status"
}

# The normal load of SR-026 AC 9 and the timing of its pages and series (TASK-112). The load test seeds 50 doctors and
# patients and a patient with 500 entries inside the backend container (the image does not hold the script, PRB-054),
# then runs from here through the proxy; Playwright starts once the load test says it is measuring and ends before it
# does. The password of the load-test accounts is generated for the run.
perf_run() {
  make_ct150
  viewer_data reference ct150
  LOAD_TEST_PASSWORD=$(openssl rand -hex 16)
  export LOAD_TEST_PASSWORD
  echo "::add-mask::$LOAD_TEST_PASSWORD"
  local dir
  dir=$(dc exec -T backend mktemp -d /tmp/loadtest.XXXXXX)
  dc cp "$ROOT/backend/scripts/load_test.py" "backend:$dir/"
  dc exec -T -e LOAD_TEST_PASSWORD -e PYTHONPATH=/app backend python "$dir/load_test.py" seed --clients 50 \
    --big-patient-entries 500 || return 1
  dc exec -T backend rm -rf "$dir"
  mkdir -p "$OUT/perf"
  "$PYTHON" "$ROOT/backend/scripts/load_test.py" run --base-url "$T246_BASE_URL/api/v1" --insecure --clients 50 \
    --think-ms 4900 --duration "${PERF_DURATION:-1200}" --json "$OUT/perf/load.json" > "$OUT/perf/load.txt" 2>&1 &
  local load=$!
  until grep -q '^measuring' "$OUT/perf/load.txt"; do
    kill -0 "$load" 2> /dev/null || { cat "$OUT/perf/load.txt" >&2; return 1; }
    sleep 2
  done
  echo "perf: load test measuring since $(date -u +%T) UTC"
  playwright perf perf.pw.ts --project "${PERF_PROJECT:-chromium}" || status=1
  echo "perf: Playwright finished at $(date -u +%T) UTC"
  wait "$load" || status=1
  cat "$OUT/perf/load.txt"
}

GROUP=${1:-}
status=0
case "$GROUP" in production | verify | purge | perf) trap write_logs EXIT ;; esac
case "$GROUP" in
  versions)
    mkdir -p "$OUT"
    (cd "$ROOT/frontend" && display node tests/e2e/browser-versions.mjs $BROWSERS) | tee "$OUT/browser-versions.txt"
    # The apt packages of the software GL are not pinned (ADD-024); record what the run got. Linux only, never fatal.
    if command -v dpkg-query >/dev/null 2>&1; then
      {
        echo "apt packages:"
        dpkg-query -W xvfb libgl1-mesa-dri libglx-mesa0 libegl1 libegl-mesa0 libgbm1 2>&1 || true
      } | tee -a "$OUT/browser-versions.txt"
    fi
    ;;
  production)
    start_stack 900
    # The engines first, then `prb113` alone on one worker (TASK-111 QA R3-L2): it makes many accounts.
    playwright workflow "${WORKFLOW_SPECS[@]}" "${browsers[@]}" || status=1
    playwright prb113 "${WORKFLOW_SPECS[@]}" --project prb113 --workers 1 || status=1
    make_ct150 || status=1
    viewer_data reference series20 ct150 || status=1
    playwright viewer-production controls.pw.ts csp.pw.ts "${browsers[@]}" || status=1
    playwright viewer-series150 series.pw.ts --grep 'ct150|multiframe' "${browsers[@]}" || status=1
    finish_group
    ;;
  verify)
    use_verify_build
    start_stack 900
    viewer_data reference series20 || status=1
    playwright viewer-verify reference.pw.ts series.pw.ts --grep-invert 'ct150|multiframe' "${browsers[@]}" || status=1
    finish_group
    ;;
  purge)
    use_verify_build
    start_stack 20
    viewer_data reference || status=1
    T246_IDLE_SECONDS=20 playwright viewer-purge purge.pw.ts "${browsers[@]}" || status=1
    finish_group
    ;;
  perf)
    start_stack 900
    perf_run || status=1
    finish_group
    ;;
  down)
    generate_env
    dc down -v --remove-orphans
    ;;
  *)
    sed -n '2,/^set -e/p' "$0" | sed '$d' >&2
    exit 2
    ;;
esac
