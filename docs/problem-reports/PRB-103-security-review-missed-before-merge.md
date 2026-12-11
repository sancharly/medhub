---
id: "PRB-103"
type: problem-report
title: "Authentication and session code merged without the signed security review"
status: open
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
criticality: major
links: []
tags: ["security", "process", "found-in:CR-012", "github:sancharly/medhub#30"]
---

# PRB-103 — Authentication and session code merged without the signed security review

## Observed

SR-031 AC 6 requires a documented, signed security review of the authentication and session management code before it is merged to the main branch. No such record is in the repository, and the code is on `main`.

## Investigation

The review was planned as TASK-113 in phase 9, after the phases that merge the code, so the order in the criterion could not be met. Nothing checks the criterion at merge time: QA reviews single tasks, and no TS covers AC 6. It is a process deviation, not a code defect.

## Safety evaluation

- **Effect:** defects in authentication, session or authorization code could have stayed undetected (RISK-001, RISK-005). None is known. The code review of July 2026 (`docs/reports/CODE-REVIEW-2026-07.md`) looked at this code and its security findings were corrected through CR-004, but it is not the signed review of AC 6.
- **Criticality:** `major`. A mandatory verification of a risk control is missing, but no exploitable defect is known. It is not `critical`: no version is released and only development data is stored.
- **Notification:** not needed; no released version exists.

## Resolution

Open. CR-012 (D-6): TASK-113 reviews the release candidate and the human signs it before the release. The past merges cannot be undone, so the criterion's "before merging" stays a recorded deviation.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
