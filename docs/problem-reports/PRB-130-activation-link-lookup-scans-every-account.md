---
id: "PRB-130"
type: problem-report
title: "GET /activation/{token} loads every account to find the token, without authentication or rate limit"
status: open
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-12-21"
updated: "2026-12-21"
criticality: major
links:
  - target: "SR-031"
    relation: relates_to
  - target: "SR-033"
    relation: relates_to
  - target: "SR-026"
    relation: relates_to
  - target: "TS-018"
    relation: relates_to
  - target: "TASK-113"
    relation: relates_to
  - target: "RISK-007"
    relation: relates_to
tags: ["security", "found-in:TASK-113", "github:sancharly/medhub#30"]
---

# PRB-130 — GET /activation/{token} loads every account to find the token, without authentication or rate limit

## Observed

Retrospective security review of 2026-12-21 (TASK-113). `backend/app/api/routers/activation.py:43-51` (the `GET /activation/{token}` handler) iterates `repo.list()` to find the account that holds the token, and the page loads it on every visit of the link. The operation is public by design (SR-033) and not rate-limited. PRB-022 (a similar scan) was rejected after reading only `backend/app/identity/activation.py`, which does not contain this loop.

## Impact

An unauthenticated client can make the API read the whole account table on every request, repeatedly, which degrades the service for all users as the table grows (availability, SR-026). It discloses nothing: the response is the same for a wrong token. The POST handler (`activation.py:54-63`) uses the service's validation. SR-026 AC 6 ("validating an activation token reads at most one account row") is therefore not met for the GET route. TC-018.6 (`backend/tests/identity/test_activation_one_row.py:92,100`) tests only `ActivationService.activate`, not the GET route, so TS-018 reports the criterion verified while the route breaks it.

## Investigation

Mechanism: the router looks the token up in Python instead of by an indexed query on the token hash. Not fixed here. Direction: look the token up by its hash with an index and add a per-client rate limit like SR-042's.

## Safety evaluation

No effect on data integrity or a clinical decision. An availability weakness on a public endpoint of a system clinicians use (RISK-007 response time). Proposed `major` because it is unauthenticated and grows with the data; `minor` is defensible while the account table is small. No released version is in use. The criticality is proposed by the reviewer; the human sets it.

## Resolution

Not fixed. Found by the retrospective security review `docs/security/security-review-mvp.md`, which does not change code.

## Version history

- 1.0 (2026-12-21) — Raised by the TASK-113 security review of commit 1618db3. `open`; criticality proposed.
- 1.1 (2026-12-21) — Criticality set to `major` by the human (CR-012 D-23). `open`.
