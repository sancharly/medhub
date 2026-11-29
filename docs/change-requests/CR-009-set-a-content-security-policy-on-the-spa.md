---
id: "CR-009"
type: change-request
title: "Set a Content-Security-Policy and a Referrer-Policy on the SPA document"
status: open
version: "1.2"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-28"
branch: "feature/phase-8-dicom-viewer"
risk_impact: affects_controls
links:
  - target: "PRB-097"
    relation: resolves
  - target: "PRB-098"
    relation: resolves
  - target: "SR-031"
    relation: relates_to
  - target: "RISK-001"
    relation: relates_to
  - target: "RISK-010"
    relation: relates_to
  - target: "TASK-247"
    relation: relates_to
  - target: "TS-011"
    relation: relates_to
  - target: "ADD-026"
    relation: relates_to
tags: ["security", "infra", "github:sancharly/medhub#29"]
---

## Reason

PRB-097 (major): SR-031 AC 2 requires a `Content-Security-Policy` on all application pages, but the SPA
document and its assets are served with none by `frontend/nginx.conf` and `infra/reverse-proxy/nginx.conf`;
only the API responses carry one (`backend/app/core/security_middleware.py`). The DICOM viewer phase
(#29) adds browser decoding with workers and WebAssembly (ADR-0025), which makes the control more
valuable and fixes what the policy must allow. The human decided (H-4, 2026-11-27) to fix it in this
phase, on the viewer branch.

PRB-098 (minor): SR-031 AC 4 requires `Referrer-Policy: strict-origin-when-cross-origin` on all
responses; the SPA document and its assets carry none (same configs, same root cause as PRB-097). The
human decided at the Plan gate (2026-11-27) to fix it in the same task, TASK-247.

## Scope

In scope (TASK-247):

- The policy of ADR-0025 decision 6 plus baseline directives (`default-src 'self'`, `object-src 'none'`,
  `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`), with the hash of the inline theme
  script; no `'unsafe-inline'` or `'unsafe-eval'` for scripts.
- Set in `frontend/nginx.conf` (`location /`) and, as the policy of record, in the SPA locations of
  `infra/reverse-proxy/nginx.conf` (`location /`, `location ~* ^/activat`) with the upstream header hidden
  so exactly one policy reaches the browser; the server-level security headers repeated in those
  locations.
- `Referrer-Policy: strict-origin-when-cross-origin` (the value `backend/app/core/security_middleware.py`
  sets on the API) in `frontend/nginx.conf` (`location /`) and the proxy's `location /`; the activation
  page (`location ~* ^/activat`) keeps its stricter `no-referrer` (SR-043 AC 4). The upstream
  `Referrer-Policy` is hidden in both proxy SPA locations so exactly one value reaches the browser
  (PRB-098).
- The proxy's own 400 for an over-limit upload (`location @upload_too_large`) carries the same
  `Content-Security-Policy` and `Referrer-Policy: strict-origin-when-cross-origin` (decision of the human,
  2026-11-28), checked by the same drift test and by a smoke check.
- A config drift test in `infra/tests`, a smoke-test check, TS-011 TC-011.10 (SR-031 AC 2 and AC 4 for
  the application pages), and TC-011.1's scope corrected.

Out of scope: the API's own CSP and `Referrer-Policy` (unchanged), report-only rollout or a reporting endpoint.

Ordering: after TASK-102 (the viewer's worker and `.wasm` needs exist and can be exercised), before
TASK-245 and TASK-246, so the viewer is verified under the policy that ships.

## Risk analysis (§7.4)

Adds no hazard and does not change the class (B). Strengthens the RISK-001 and RISK-010 controls against
script injection. Introduced risk: a policy that is too strict breaks a page or the viewer (availability,
RISK-007); mitigated by the started-stack check in three engines with no CSP violation, and by the
theme-script hash drift test. The `Referrer-Policy` makes explicit what the target browsers already do by
default (RISK-001: no SPA path sent to another origin) and changes nothing on the activation page.

## Verification approach

- `infra/tests/test_spa_csp.py` (unittest): identical policy in both configs, required directives present,
  no unsafe script sources, theme-script hash matches, API location untouched; `Referrer-Policy` equal to
  the backend middleware's value on both `location /` blocks, `no-referrer` kept on `/activat`, upstream
  header hidden in both proxy SPA locations; negative controls recorded.
- `infra/smoke-test.sh`: exactly one CSP on `/` and `/activation/x`, exactly one `Referrer-Policy` on `/`
  (`strict-origin-when-cross-origin`) and on `/activation/x` (`no-referrer`), the backend headers on the
  API.
- Started stack: sign-in, clinical entry, upload, download, activation page and the viewer (Explicit VR LE,
  JPEG-LS Lossless, JPEG 2000 Lossless) in Chromium, Firefox and WebKit with no CSP violation; again in
  TASK-246 with the full viewer.
- `traceability-check` on CR-009, PRB-097, PRB-098, TASK-247, TS-011, SR-031: 0 errors.

## Version history

- 1.0 (2026-11-27) — Created at the viewer phase Plan stage (Software Architect role), decision H-4.
  `open`. The human closes it in MedTrace after the merge.
- 1.1 (2026-11-27) — Plan gate decision of the human: scope widened to the SPA `Referrer-Policy`
  (SR-031 AC 4), `resolves` PRB-098 added; verification extended. Still `open`.
- 1.2 (2026-11-28) — Decision of the human: the proxy's own over-limit upload 400 (`@upload_too_large`) also
  carries the CSP and `Referrer-Policy`, checked by the same drift test; moved from out of scope into scope.
  Still `open`.
