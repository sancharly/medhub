---
id: "PRB-101"
type: problem-report
title: "API responses behind the proxy carry the security headers twice"
status: open
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-11-28"
updated: "2026-11-29"
criticality: minor
links: []
tags: ["security", "infra", "backend", "found-in:TASK-247", "predates-phase-8", "github:sancharly/medhub#29"]
---

# PRB-101 — API responses behind the proxy carry the security headers twice

## Observed

Found during TASK-247 (SPA Content-Security-Policy, CR-009), reported by the human on 2026-11-28. Through the
reverse proxy, `/api/*` and `/healthz` responses carry `Strict-Transport-Security`, `X-Content-Type-Options` and
`X-Frame-Options` twice each: once from the proxy's server level and once from the backend's
`SecurityHeadersMiddleware`. QA confirmed it on a started proxy: each of the three headers appears two times on
`/api/*` and on `/healthz`. The duplication predates phase 8.

## Impact

The two copies of each header have identical values (`nosniff`, `DENY`, the same HSTS value), so the effective
policy is the one SR-031 AC 4 and SR-008 require. Duplicate header lines are a protocol irregularity: how a
browser or an intermediary reads two lines of a single-valued header is implementation-specific, and a future
change to one copy only would make them disagree with unpredictable results. No loss of a control is observed.

## Investigation

- `infra/reverse-proxy/nginx.conf` sets HSTS (line 42), `X-Content-Type-Options` (line 45) and
  `X-Frame-Options` (line 46) with `add_header ... always` at server level.
- `location /api/` (lines 77 to 92) and `location /healthz` (lines 109 to 111) have no `add_header` and no
  `proxy_hide_header`, so nginx inherits the three server-level headers and also passes through the upstream's.
- `backend/app/core/security_middleware.py` (`_SECURITY_HEADERS`, lines 24 to 33) sets `Content-Security-Policy`,
  `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Strict-Transport-Security` on every FastAPI
  response (`SecurityHeadersMiddleware`, registered in `backend/app/main.py:117`). Both layers therefore emit the
  three headers above. `Content-Security-Policy` and `Referrer-Policy` stay single on both locations, because the
  proxy sets neither there.
- Root cause: the proxy's server-level headers (SR-008) and the backend middleware (SR-031 AC 4) were each added
  to be safe on their own, and no test checks the header count on a response that crosses both. TS-011 TC-011.1
  runs against the FastAPI `TestClient`, without the proxy; the smoke test checks the SPA's single headers
  (TASK-247, CR-009), not the API's counts.
- Evidence: QA, on a started proxy (2026-11-28): two copies of each of the three headers on `/api/*` and
  `/healthz`. Consistent with the configs above.

## Safety evaluation

- Data integrity and clinical function: not affected. The headers restrict how a browser treats the response
  (sniffing, framing, transport); they do not change content.
- Safety-related function or clinical decision: none. The related hazard is privacy (RISK-001, RISK-003), and
  both copies carry the required value, so the control is in force.
- Criticality `minor`: headers the requirements name appear twice with the same value; no unacceptable risk
  results. It would rise only if the copies diverged or a browser dropped both.
- Released versions: no `release` record exists, so no version in use is affected and no notification is needed.

## Resolution

Not started. Left `open` with no change request, to be fixed later by decision of the human. Two options, not
decided:

1. `proxy_hide_header` for the three headers in `location /api/` and `location /healthz`, so the proxy's copy is
   the one of record.
2. Drop the server-level lines for the locations that proxy the backend, so the backend's copy is the one.

Either comes with a smoke check that each header appears once on `/api/*` and `/healthz`.

## Source

Reported by the human during TASK-247 (2026-11-28); confirmed by QA on a started proxy; recorded by the
Software Architect role.

## Version history

- 1.0 (2026-11-28) — Created (Software Architect role). `open`, `minor`; no CR.
- 1.1 (2026-11-29) — TASK-246: line ranges corrected (`location /api/` lines 77 to 92, `location /healthz` lines 109 to 111). `open`.
