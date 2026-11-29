---
id: "PRB-102"
type: problem-report
title: "A refused JPEG-LS object also raises an uncaught promise rejection"
status: open
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-11-29"
updated: "2026-11-29"
criticality: minor
links: []
tags: ["frontend", "dicom-viewer", "found-in:TASK-246", "github:sancharly/medhub#29"]
---

# PRB-102 — A refused JPEG-LS object also raises an uncaught promise rejection

## Observed

Found during TASK-246 (QA finding QA-R1-3), in the reference run of 2026-11-29. When the viewer opens a JPEG-LS Lossless object whose codestream is damaged in the middle (the
`damaged-jls` case of `frontend/tests/dicom-reference/`, TS-020 TC-020.11), the viewer shows "The image could not be decoded" and no image, as it should, and the browser also
reports one uncaught exception on the page: "Invalid JPEG-LS stream, the encoded bit stream contains a general structural problem" (Chromium, Firefox and WebKit; Firefox also logs
"Error executing method 'decodeTask' on worker 'dicomImageLoader'"). The same extra rejection was noted for a cut file in the dev-server run of TASK-243 (TS-020, round 1 row
"Three slices, the middle one cut short"). The decode worker's rejection is handled by the adapter (the refusal shows), and a second, unhandled rejection of the same decode
reaches the page.

## Impact

No wrong or partial image: the object is refused and Download stays. The effect is console noise and, in an environment that reports uncaught page errors (error monitoring, a test
runner), a false alarm for a correct refusal. Whether it also happens for the error paths of the other codecs was not observed: the damaged SV1 and JPEG 2000 objects of this run were displayed, so no error path was reached.

## Investigation

Not done beyond the observation. Candidates: the loader's worker call rejects once for `loadAndCacheImage` (caught in `loadFrames`) and a second promise of the same task is not
awaited; or the library's own logging of the failure surfaces as an uncaught exception. Neither was confirmed. The adapter is `frontend/src/modules/dicom-viewer/cornerstone.ts`
(`loadFrames`).

## Safety evaluation

- Data integrity and clinical function: not affected; the refusal is the safe outcome of RISK-003 (damaged JPEG-LS is refused, unlike damaged SV1 and JPEG 2000).
- Safety-related function or clinical decision: none.
- Criticality `minor`: a diagnostic message, no unacceptable risk.
- Released versions: no `release` record exists, so no notification is needed.

## Resolution

Not started. Left `open`, no change request, to be decided by the human.

## Source

Reported by QA on TASK-246 round 1 (2026-11-29); observed by the Software Developer role in the TASK-246 run (RISK-003 1.9, TS-020 TC-020.11).

## Version history

- 1.0 (2026-11-29) — Created (Software Developer role). `open`, `minor`; no CR.
