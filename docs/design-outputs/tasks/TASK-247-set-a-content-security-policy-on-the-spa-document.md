---
id: "TASK-247"
type: task
title: "Set a Content-Security-Policy and a Referrer-Policy on the SPA document"
status: approved
version: "1.8"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-29"
links:
  - target: "SR-031"
    relation: implements
  - target: "RISK-001"
    relation: mitigates
  - target: "RISK-010"
    relation: mitigates
  - target: "CR-009"
    relation: relates_to
  - target: "PRB-097"
    relation: relates_to
  - target: "PRB-098"
    relation: relates_to
  - target: "TASK-102"
    relation: relates_to
  - target: "TS-011"
    relation: relates_to
  - target: "ADD-026"
    relation: relates_to
tags: ["phase:8-frontend-module-system-dicom", "issue:29", "infra", "security", "control:protective", "cr:CR-009"]
---

# TASK-247 — Set a Content-Security-Policy and a Referrer-Policy on the SPA document

- **Software item / unit:** SI-DEPLOY (ADD-026: reverse proxy and the frontend image's static server,
  `frontend/nginx.conf`). No application code change. ADD-026 (approved) gains the SPA CSP at its next
  revision in TASK-245's records pass.
- **Implements:** SR-031 AC 2 ("A `Content-Security-Policy` HTTP response header is set on all
  application pages"), for the application pages: today only API responses carry one
  (`backend/app/core/security_middleware.py`), the SPA document and its assets carry none (PRB-097);
  SR-031 AC 4 (`Referrer-Policy: strict-origin-when-cross-origin` on all responses) for the same pages,
  which carry nosniff and `X-Frame-Options` but no `Referrer-Policy` (PRB-098; decision of the human at
  the Plan gate, 2026-11-27).
- **Resolves:** PRB-097 and PRB-098, through CR-009 (the `resolves` links are on CR-009).
- **Mitigates:** RISK-001 (script injection in the SPA could read clinical data the signed-in user can
  see), RISK-010 (a compromised browser dependency cannot load code or send data to another origin).
- **Depends on:** TASK-102 (the viewer's worker, `.wasm` and blob needs are known and testable). Before
  TASK-245 and TASK-246. Parallel with TASK-103, TASK-242, TASK-243.
- **Size:** M (two nginx configs, one infra test file, two smoke-test checks, TS-011).

## Policy (ADR-0025 decision 6, plus the baseline directives)

```
default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'sha256-<theme script>'; worker-src 'self';
connect-src 'self'; img-src 'self' data: blob:; style-src 'self' <see below>; font-src 'self';
object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

- `'sha256-…'` is the hash of the inline theme script in `frontend/index.html` as emitted into
  `dist/index.html` by `npm run build` (compute it from the built file, not the source, in case Vite
  changes whitespace). No `'unsafe-inline'` and no `'unsafe-eval'` in `script-src`.
- `style-src`: start from `'self'`. MUI/Emotion inserts `<style>` elements at run time; if the app does not
  render without it, the smallest working option is chosen and recorded here (a nonce is not available
  from static nginx, so `'unsafe-inline'` for styles only is the expected fallback; it does not allow
  script). Record which one and why.
- `worker-src 'self'`: the decode worker is a same-origin ES module worker (ADR-0025 decision 6). If the
  built loader still creates a `blob:` worker, stop and return it to the architect (it changes ADR-0025)
  rather than adding `blob:` silently.

## Referrer-Policy (SR-031 AC 4, PRB-098)

- Value `strict-origin-when-cross-origin`, the same string as `_SECURITY_HEADERS["Referrer-Policy"]` in
  `backend/app/core/security_middleware.py` (SR-031 AC 4 names it), on the SPA document and assets.
- The activation page keeps `Referrer-Policy: no-referrer` in the proxy's `location ~* ^/activat`
  (SR-043 AC 4, TASK-206: the token is a path segment). It is stricter than AC 4's value and is kept
  unchanged; if the human reads AC 4 as requiring the literal value on that page too, it goes back to the
  human (it would conflict with SR-043 AC 4), not changed here.

## Where it is set (both configs, one policy)

- `frontend/nginx.conf`: `add_header Content-Security-Policy "<policy>" always;` and
  `add_header Referrer-Policy "strict-origin-when-cross-origin" always;` in `location /`, so the document
  and assets carry both when the image is reached directly (CI, local runs).
- `infra/reverse-proxy/nginx.conf`: on the two locations that serve the SPA, `location /` and
  `location ~* ^/activat`, `proxy_hide_header Content-Security-Policy;` plus the same `add_header`, so
  exactly one policy reaches the browser and the proxy is the policy of record. In the same two locations
  `proxy_hide_header Referrer-Policy;` (the frontend image now sends one), then
  `add_header Referrer-Policy "strict-origin-when-cross-origin" always;` in `location /` and the existing
  `add_header Referrer-Policy "no-referrer" always;` in `/activat`, so exactly one value reaches the
  browser on each. Both locations then use
  `add_header`, which replaces the server-level headers, so HSTS, `X-Content-Type-Options` and
  `X-Frame-Options` are repeated there (the existing pattern of `/activat` and `@upload_too_large`).
  `/api/` keeps the backend's own API policy and `Referrer-Policy` untouched (no `add_header` and no
  `proxy_hide_header` for either there).
- Confirm `.wasm` is served as `application/wasm` through the proxy (TASK-102 checked the image).

## Tests (write first)

- `infra/tests/test_spa_csp.py` (unittest, like the other `infra/tests`): parses both nginx configs; the
  policy string is identical in `frontend/nginx.conf` and in both SPA locations of the proxy; each
  required directive is present; `script-src` has no `'unsafe-inline'`/`'unsafe-eval'`; the hash equals
  the SHA-256 of the inline script in `frontend/index.html` after the same normalisation the build
  applies (a theme-script edit without a policy update fails); the proxy SPA locations repeat HSTS,
  nosniff and `X-Frame-Options`; `/api/` has no `add_header Content-Security-Policy`.
  `Referrer-Policy`: the value in `frontend/nginx.conf` `location /` and in the proxy's `location /` is
  equal to the `Referrer-Policy` value read from `_SECURITY_HEADERS` in
  `backend/app/core/security_middleware.py` (a change on one side without the other fails); `/activat`
  keeps `no-referrer`; both proxy SPA locations hide the upstream `Referrer-Policy`; `/api/` sets none.
- `infra/smoke-test.sh`: `GET /` and `GET /activation/x` through the proxy return exactly one
  `Content-Security-Policy` header equal to the policy; `GET /` and a hashed asset under `/assets/` return
  exactly one `Referrer-Policy: strict-origin-when-cross-origin`, `GET /activation/x` exactly one
  `Referrer-Policy: no-referrer` (the existing activation check, extended to count one header);
  `GET /api/v1/health` (or `/healthz`) keeps the backend policy and its `Referrer-Policy`.

## Verification records

- **TS-011** (approved 1.7 → 1.8, approval record removed, `in_review`): add **TC-011.10** (`verifies`
  SR-031 AC 2 and AC 4 for application pages: exactly one CSP and exactly one `Referrer-Policy`, with the
  values above, from the config test and the smoke-test checks). Correct TC-011.1's scope statement: it
  shows the API responses' headers, not the SPA's (PRB-097 and PRB-098 Investigation).

## Verification

- `python3 -m unittest discover -s infra/tests` and `bash -n infra/smoke-test.sh` pass.
- Negative controls: remove the CSP header from the proxy `location /` → the new test and the smoke check
  fail; restore → they pass. Change the `Referrer-Policy` value in `frontend/nginx.conf` only, and
  separately drop `proxy_hide_header Referrer-Policy` from the proxy `location /` → the drift test fails
  (and, on a started stack, the smoke check sees two headers); restore → they pass.
- Started stack (`infra/` Compose, images built from the working tree, throwaway secrets): smoke test
  0 failed; in Chromium, Firefox and WebKit (WebKit: TASK-246), sign in, open a clinical entry, upload and download an
  attachment, the activation page, and open a CT (Explicit VR LE), a JPEG-LS Lossless and a JPEG 2000
  Lossless study in the viewer (needs TASK-102): each works and the console shows no CSP violation.
- Frontend unchanged, but `npm run build` on Node 24.22.2 (H-7) to take the hash from `dist/index.html`.
- `traceability-check` on TASK-247, TS-011, PRB-097, PRB-098, CR-009, SR-031: 0 errors.

## Acceptance criteria

- [x] Every SPA response through the proxy and from the frontend image carries exactly one CSP with the
      ADR-0025 directives and exactly one `Referrer-Policy` (the API's value; `no-referrer` on the
      activation page); the API keeps its own (SR-031 AC 2, AC 4; PRB-097, PRB-098).
- [x] The app and the viewer work under it with no violation in Chromium and Firefox (WebKit moves to
      TASK-246, human decision 2026-11-29); the policy and the theme-script hash are drift-tested
      (RISK-001, RISK-010).
- [x] TC-011.10 written; PRB-097 and PRB-098 Resolution filled and `resolved` (never `closed`).

## Implementation notes (Software Developer role, 2026-11-28)

**Final policy** (identical in `frontend/nginx.conf` `location /` and in the proxy's `location /`, `location ~* ^/activat` and `@upload_too_large`):

```
default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'sha256-hLAqD1jApBewHmPXZKB6yAi6H3lX2g4h7Jj7f9IhMes='; worker-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

`Referrer-Policy: strict-origin-when-cross-origin` on `/`, assets and the over-limit 400; `no-referrer` on the activation page. Human decisions of 2026-11-28 applied: activation page keeps `no-referrer`; `@upload_too_large` also carries both headers (CR-009 1.2, PRB-098 1.1).

**Files:** `frontend/vite.config.ts`, `frontend/tests/viteConfig.test.ts` (font inlining), `frontend/nginx.conf`, `infra/reverse-proxy/nginx.conf`, `infra/tests/test_spa_csp.py` (new), `infra/smoke-test.sh` (section 15), TS-011 (1.8, TC-011.10), CR-009 (1.2), PRB-097, PRB-098, this record.

**Theme-script hash:** `hLAqD1jApBewHmPXZKB6yAi6H3lX2g4h7Jj7f9IhMes=`, taken from `frontend/dist/index.html` after `npm run build` on Node 24.22.2. The inline script is byte-identical in `index.html` and `dist/index.html` (Vite does not rewrite it), so the drift test hashes the source file.

**`style-src` evidence (the fallback was needed).** With `style-src 'self'` the app rendered unstyled in Chromium: every Emotion `<style>` element (`data-emotion` `css`, `css-global`) is created empty with no CSSOM sheet, the console reports "Applying inline style violates ... 'style-src 'self''" for each, and the hash it offers is that of the empty string (`47DEQpj8...`), so a hash cannot be listed. A nonce is not available from static nginx. Fallback: `'unsafe-inline'` for styles only; it does not allow script. With it the app, viewer and activation page are styled and raise no style violation. The drift test pins `style-src` to exactly `'self' 'unsafe-inline'`.

**No `blob:` worker and no directive beyond ADR-0025 was added.** Workers, `.wasm` (served `application/wasm` through the proxy), blob images and the decode path all run under the policy with no violation.

**Fonts (human decision 2026-11-28, option b).** The first run showed one `font-src 'self'` violation per page: Vite inlined a small font face (Manrope Variable, Cyrillic-extended subset) as a `data:font/woff2` URL (default `assetsInlineLimit` 4 KiB). `frontend/vite.config.ts` now sets `build.assetsInlineLimit` to a function returning `false` for `.woff`/`.woff2` (other assets keep the default), so `font-src 'self'` stays strict and no directive beyond ADR-0025 was added. The build emits 13 `.woff2` files under `dist/assets/` (the 12 existing ones plus `manrope-cyrillic-ext-wght-normal-*.woff2`, 2.55 kB, now a file), served `font/woff2`; `dist` CSS holds no `data:font`. Initial JavaScript: 162.45 kB gzip before, 162.46 kB after (budget 165 kB; the entry hash changed, the font moved out of CSS, not JS). Check that fails if a font is inlined again: `frontend/tests/viteConfig.test.ts` ("never inlines a font as a data: URL ...", tested on `.woff2`, `.woff`, `.WOFF2`, and a non-font left on the default). `style-src 'self' 'unsafe-inline'` is accepted by the human as a recorded deviation (the architect records it in ADR-0025 and RISK-001); the drift test keeps pinning it exactly. The duplicate `X-Content-Type-Options` / `X-Frame-Options` on `/api/` (proxy server level plus backend) is PRB-101 (`docs/problem-reports/PRB-101-api-responses-carry-two-copies-of-the-security-headers-behind-the-proxy.md`); `Strict-Transport-Security` is doubled there too, not only the other two. Not fixed here.

**Browsers (QA round 1 evidence):** Chromium (developer run, above) and headless Firefox 161 (QA): the policy gave 0 violations on the app pages, the activation page, and the viewer (Explicit VR LE, `.4.70`, `.4.80`, `.4.90`, a five-slice series, window/level), with exactly one header pair everywhere. Chromium and Firefox are done; WebKit is in TASK-246 (human decision, 2026-11-29).

**Tests:** `python3 -m unittest discover -s infra/tests`: 189 passed. `bash -n infra/smoke-test.sh`: ok. Negative controls on `test_spa_csp.py`: CSP removed from proxy `location /` (1 failure), `Referrer-Policy` changed in `frontend/nginx.conf` only (1), `proxy_hide_header Referrer-Policy` dropped from proxy `location /` (1), wrong hash (5); restored, all pass. On the started stack the dropped `proxy_hide_header Referrer-Policy` gave 2 headers and 2 smoke failures; restored, `smoke-test.sh` 89 passed, 0 failed. (The CSP-removal control was run on the config test only, not on a started stack.)

**Headers (curl through the proxy, scratch stack):** one CSP and one `Referrer-Policy` on `/`, on `/assets/index-*.js`, on `/activation/x` (`no-referrer`) and on the over-limit upload 400 (declared `Content-Length` of 160 MB); `/healthz` keeps the backend's own CSP and `Referrer-Policy`; a `.wasm` asset answers `application/wasm`.

**Browsers: Chromium only** (the Browser pane); Playwright is not available here, so Firefox and WebKit follow in TASK-246. Run twice on a scratch stack built from the working tree; the second run (after the font change, fresh stack, fresh tab, `securitypolicyviolation` listener plus console) shows **zero CSP violations**: seeded-doctor sign-in, patients, clinical entries, appointments, attachment upload (201) and download (200, 64 bytes), the viewer on Explicit VR LE CT, JPEG Lossless SV1 (`.4.70`), JPEG-LS Lossless (`.4.80`), JPEG 2000 Lossless (`.4.90`), a five-slice series (slice 3 of 5) and window width 400 to 440, and the activation page. Fonts load from same-origin files. Screenshots (second run): `TASK-247-smoke-screenshots/`.

**Header checks (second run, curl through the proxy):** one CSP and one `Referrer-Policy` on `/`, `/assets/index-*.js`, `/activation/x` (`no-referrer`) and the over-limit 400; a `.woff2` answers `font/woff2`; `infra/smoke-test.sh` 89 passed, 0 failed.

**Frontend gates (Node 24.22.2):** `vitest run` 911 passed; `npm run lint`, `npm run typecheck` clean; `npm run build` passed with the budget (162.46 kB gzip of 165 kB). Node 20.19.0: `vitest run` 889 passed, 22 skipped (3 files, as before for that Node). `prettier --check` on `tests/viteConfig.test.ts` warns; it warned on the committed file too (pre-existing), `vite.config.ts` is clean.

**Scratch stack:** both runs used project `t247` (images from the working tree, throwaway secrets in its own `.env`); torn down with `down -v --rmi local`, credentials and `.env` deleted, no `t247` volume or image left; the dev `infra` stack untouched.

## QA review, round 1 (2026-11-28): CHANGES REQUESTED

The configuration, the drift test and the smoke checks are correct. One HIGH style finding blocks approval. Two
MEDIUM record findings must be settled before the acceptance criteria can be ticked.

- **QA-R1-1 [HIGH] Prettier violation in the new test lines.** `frontend/tests/viteConfig.test.ts:48` and `:50` are
  over the 100-column `printWidth` of `frontend/.prettierrc`. `prettier --check` fails on the working tree. The file
  is clean at HEAD and at b30057b, as checked with `git show HEAD:frontend/tests/viteConfig.test.ts | prettier
  --stdin-filepath tests/viteConfig.test.ts`, which gives no diff. The warning is therefore not pre-existing, and the
  only differences are in the TASK-247 hunk. **Fix:** from `frontend/`, run `npx --no-install prettier --write
  tests/viteConfig.test.ts`. Because HEAD is clean, this rewraps only lines 48 and 50.
- **QA-R1-2 [MEDIUM] Acceptance criterion 2 says three engines, but only two are evidenced.** The developer's
  evidence is Chromium only. The QA round adds Firefox 161 headless; see the evidence below. WebKit has not been run.
  PRB-097's Resolution names Chromium only and does not say what is still to do. **Fix:** do one of these:
  - Record in this task's acceptance criterion 2, with the human's acknowledgement, that WebKit moves to TASK-246.
    Add the Firefox evidence, and add the same line to the PRB-097 Resolution.
  - Run WebKit now.
- **QA-R1-3 [MEDIUM] PRB-101 does not exist.** The human decided on 2026-11-28 that the duplicate API headers become
  PRB-101. No PRB-101 file is in `docs/problem-reports/`, and the traceability check reports E7 "PRB-101 missing".
  On a started proxy, `/api/v1/me` and `/healthz` carry **two** `Strict-Transport-Security`, two
  `X-Content-Type-Options` and two `X-Frame-Options` headers. The doubled HSTS is not mentioned in this task's notes.
  **Fix (architect):** open PRB-101 (`open`) covering all three doubled headers, and reference it here by ID. This
  does not change TASK-247's code.
- **QA-R1-4 [LOW] `img-src data:` has no recorded justification, and Firefox did not need it.** ADR-0025 decision 6
  lists `data:` as required but gives no reason. In headless Firefox 161, a policy with `img-src 'self' blob:` (no
  `data:`) gave **zero** violations across the app pages, the activation page, the viewer (Explicit VR LE, `.4.70`,
  `.4.80`, `.4.90`, a five-slice series) and a window/level drag. A policy without `blob:` gave one `img-src blob:`
  violation per viewer page (`ViewerPage-*.js`: the Cornerstone tool cursor is a `blob:` URL), so `blob:` is
  justified. The bundle's only `data:image` uses are these:
  - Cornerstone's JPEG Baseline colour decode (`data:image/jpeg`). It cannot be reached because `.4.50` is refused
    by the allow-list.
  - The colormap SVG filter and the tool-cursor SVG source strings (`data:image/svg+xml`).

  **Fix (architect, at TASK-246 after WebKit):** either record why `data:` is kept in the ADR-0025 note and in
  TC-011.10, or drop it from the four copies and from the drift test.
- **QA-R1-5 [LOW] The drift test accepts a commented-out header and a duplicated directive.** In
  `infra/tests/test_spa_csp.py:34`, `directive_values` also matches `#add_header Content-Security-Policy ...`.
  Mutant: the CSP in `@upload_too_large` commented out, and the test still passes. The smoke test catches this case
  on a started stack. Separately, `directives()` (line 56) builds a dict, so a policy with `script-src *;
  script-src 'self' ...` passes: the dict keeps the last value, but browsers enforce the first. **Fix:** strip `#`
  comments from the config text before matching, and assert that no directive name occurs twice.
- **QA-R1-6 [LOW] PRB-097 record hygiene.** The version goes from 1.0 to 1.2 with no 1.1 history entry. The
  RISK-001 CSP row's verification cell still reads "Planned (2026-11-27) ... `/` and `/activation/x`", although the
  TC-011.10 smoke now also covers an asset and the over-limit 400. **Fix:** add the missing history entry or explain
  the jump. Refresh the RISK-001 cell when it is re-scored at TASK-246.

Things checked and accepted:
- The `no-referrer` activation page, both headers on the over-limit 400, fonts not inlined, and the
  `style-src 'unsafe-inline'` deviation all match the human's 2026-11-28 decisions. Firefox also blocks every Emotion
  `<style>` under `style-src 'self'` (`style-src-elem` violations, 0 CSS rules applied).
- `@upload_too_large` and the activation location each give exactly one CSP and one `Referrer-Policy`. The named
  location answers from nginx itself, so no upstream header is present, and the activation location hides the
  image's pair. Smoke-check mutants confirm this: without the hide there are 2 headers, and without the CSP there are 0.
- The inline-script hash matches the built `dist/index.html`.

QA evidence (2026-11-28):
- Infra tests: `python3 -m unittest discover -s infra/tests` passed 189 tests. `bash -n infra/smoke-test.sh` passed.
- Drift-test mutants: 30 run on a scratch copy, 27 killed, control OK. Killed mutants include a policy differing
  between the image and the proxy, a missing `object-src`, `script-src 'unsafe-inline'` and `'unsafe-eval'`, a
  `blob:` worker, a remote source, `font-src data:`, an edited theme script, and a server-level CSP. The survivors
  are the commented-out header and the duplicate directive (QA-R1-5), and a new proxy location that is not
  enumerated, which is out of the test's scope.
- Font mutants on `vite.config.ts`: 5 of 5 killed by `viteConfig.test.ts`. A real build without
  `assetsInlineLimit` emits `data:font/woff2`, and with it emits 13 `.woff2` files and no `data:font`.
- Frontend on Node 24.22.2: lint 0, typecheck 0, vitest 911 passed, build within the budget (162.46 kB of 165 kB).
  On Node 20.19.0: 889 passed, 22 skipped.
- `nginx -t` passed on both configs with the pinned `nginx:1.31.8-alpine` image. A scratch proxy ran the real
  configs with a stub API on network `t247qa`, using synthetic data only and pulling nothing:
  - `/`, the SPA fallback, a JS asset, `.wasm` (`application/wasm`), `.woff2` (`font/woff2`), `/activation/x`,
    `/ACTIVATION/x`, `/activate?token=` and the over-limit 400 each carried one CSP and one `Referrer-Policy`.
  - The extracted smoke section 15 gave 10 passed, 0 failed.
- Headless Firefox 161 (WebDriver BiDi, fresh profile per policy) under the policy as shipped gave **0** violations
  on profile, patients, clinical entries, appointments, consent, the viewer (CT Explicit VR LE, JPEG Lossless SV1,
  JPEG-LS, JPEG 2000 Lossless, a five-slice series, with a drag) and the activation page. Inline probes confirmed
  that the policy was active. The stack was torn down: containers, network and profile removed.
- Traceability (fallback `trace.py`) on TASK-247, CR-009, PRB-097, PRB-098, TS-011 and RISK-001: 0 errors and
  51 warnings. All the warnings are pre-existing W5 (approved elements linking to draft RISK-001 or RISK-003, or to
  `in_review` TS-011 or SR-017) and W6 (CR-002 to obsolete SOUP). With PRB-101 in scope there is 1 error: E7, PRB-101
  missing (QA-R1-3).

## Round 2 (Software Developer role, 2026-11-29)

- QA-R1-1: `npx --no-install prettier --write tests/viteConfig.test.ts`; `prettier --check` on `tests/viteConfig.test.ts` and `vite.config.ts` is clean.
- QA-R1-2: acceptance criterion 2 now says Chromium and Firefox, WebKit to TASK-246; Firefox evidence added to the notes and to PRB-097's Resolution.
- QA-R1-3: PRB-101 referenced by ID in the notes, with the doubled HSTS noted.
- QA-R1-5: `infra/tests/test_spa_csp.py` strips `#` comments before matching directives and blocks, and asserts no CSP directive name appears twice. Mutants re-run: `@upload_too_large` CSP commented out fails (1 failure); `script-src *; script-src 'self' ...` in both configs fails (3 failures); restored, all 189 pass.
- QA-R1-6: PRB-097's version history completed (1.1 entry added).
- QA-R1-4 (`img-src data:`) and the RISK-001 wording are left for TASK-246, as decided.

## QA review, round 2 (2026-11-29): APPROVED

All five round 1 fixes are verified. The two items deferred to TASK-246 (QA-R1-4 and the RISK-001 verification
cell) are carried there. There is no CRITICAL, HIGH or MEDIUM finding.

- QA-R1-1 is fixed.
  - `prettier --check vite.config.ts tests/viteConfig.test.ts` exits 0, and eslint on both files exits 0.
  - The test-file diff against HEAD removes no line, so only the task's hunk changed.
- QA-R1-2 is fixed. Acceptance criterion 2 now names Chromium and Firefox, with WebKit moved to TASK-246 by the
  human's decision of 2026-11-29. TASK-246 already runs WebKit through the proxy with this CSP active and checks
  for no violation (its steps at lines 81 to 84). PRB-097 1.3 cites the Firefox evidence.
- QA-R1-3 is fixed. PRB-101 1.0 is `open` and `minor` with no CR, covers HSTS, nosniff and XFO, and has a sound
  safety evaluation.
- QA-R1-5 is fixed, with comments stripped and duplicate directives refused. The mutant set grew to 35: 33 killed,
  control OK. The commented-out `@upload_too_large` CSP and the duplicate `script-src` are now killed, as are new
  mutants for a commented hide, a commented `Referrer-Policy` and HSTS, and a duplicate `object-src`. Two mutants
  survive:
  - A commented extra CSP in `frontend/nginx.conf` next to the real one. It is equivalent, since nginx ignores the
    comment.
  - A new proxy location that is not listed. That is outside the test's scope.
- QA-R1-6 is fixed. PRB-097 has its 1.1 history entry.
- The nginx configs, the policy and `vite.config.ts` are unchanged since round 1, so the round 1 evidence still
  applies: the scratch proxy, the smoke section 15 run, and the headless Firefox run with 0 violations.

Carried, LOW, not blocking:
- **QA-R1-4:** record or drop `img-src data:`. Owner: architect, at TASK-246.
- **QA-R1-6 (second part):** refresh the RISK-001 CSP row's verification cell. Owner: architect, at TASK-246.
- **QA-R2-1:** TASK-246's record does not yet list these two carried items. **Fix:** add them to TASK-246 when it
  starts.
- **QA-R2-2:** PRB-101's Investigation gives `location /api/` as lines 77 to 95 and `location /healthz` as 109 to
  112. In `infra/reverse-proxy/nginx.conf` they are 77 to 92 and 109 to 111. **Fix:** correct the ranges at the
  record's next revision.
- **QA-R2-3:** this task's "Verification" section, around line 129, still lists WebKit. Acceptance criterion 2 is
  the record of the decision, so this is plan text only. **Fix:** optionally add "(WebKit: TASK-246)".

Verification run (round 2):
- Infra tests: `python3 -m unittest discover -s infra/tests` passed 189 tests. `bash -n infra/smoke-test.sh` exits 0.
- Frontend on Node 24.22.2: lint 0, typecheck 0, vitest 911 passed. On Node 20.19.0: 889 passed, 22 skipped.
- Traceability (fallback `trace.py`) on TASK-247, CR-009, PRB-097, PRB-098, PRB-101, TS-011 and RISK-001:
  0 errors and 51 warnings. All the warnings are pre-existing W5 (approved elements linking to draft RISK-001 or
  RISK-003, or to `in_review` TS-011 or SR-017) and W6 (CR-002 to obsolete SOUP).
- PRB-097 and PRB-098 are `resolved`, and CR-009 carries `resolves` links to both. CR-009 stays `open`.

## Version history

- 1.0 (2026-11-27) — Created at the viewer phase Plan stage (Software Architect role) for decision H-4:
  fix PRB-097 in this phase under CR-009. `draft`.
- 1.1 (2026-11-27) — Plan gate decision of the human: the SPA `Referrer-Policy` (SR-031 AC 4, PRB-098)
  added under the same CR-009: the API's value on `location /` of both configs, `no-referrer` kept on the
  activation page, upstream header hidden in the proxy's SPA locations, drift test against
  `security_middleware.py`, smoke checks and TC-011.10 extended. Stays `draft`.
- 1.2 (2026-11-28) — Implemented (Software Developer role); `style-src` fallback recorded; one `font-src` question open. `in_review`.
- 1.3 (2026-11-28) — Human decisions: fonts no longer inlined by Vite (option b, check added), `style-src` `'unsafe-inline'` accepted as a recorded deviation; re-verified in Chromium on a fresh stack with no violation. `in_review`.
- 1.4 (2026-11-28) — QA review round 1: CHANGES REQUESTED (QA-R1-1 HIGH Prettier in the new test lines; QA-R1-2, QA-R1-3 MEDIUM; QA-R1-4 to QA-R1-6 LOW). `in_review` → `draft`.
- 1.5 (2026-11-29) — Round 2: QA-R1-1, QA-R1-2, QA-R1-3, QA-R1-5, QA-R1-6 addressed; WebKit moved to TASK-246. `in_review`.
- 1.6 (2026-11-29) — QA review round 2 (QA Engineer role): APPROVED; acceptance criteria ticked; QA-R1-4 and the RISK-001 cell carried to TASK-246 with QA-R2-1 to QA-R2-3 (LOW). `in_review` → `approved`.
- 1.7 (2026-11-29) — TASK-246 carried item QA-R2-3: the Verification section says "(WebKit: TASK-246)". Plan text only (acceptance
  criteria unchanged). Content change to an approved record, so `in_review`; QA approves.
- 1.8 (2026-11-29) — QA review of TASK-246 (round 2): `approved` (status only; content unchanged).
