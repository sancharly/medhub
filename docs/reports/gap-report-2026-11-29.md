# Gap report — 2026-11-29

Scope: SR-015 to SR-018, SR-026, RISK-001, RISK-003, TS-005, TS-010, TS-019 to TS-021, SOUP-038 onwards, PRB-097, CR-009, PRB-100, CR-011, TASK-100 to TASK-103, TASK-242 to TASK-248 (TASK-246 verification; fallback procedure, no MedTrace run)  ·  Records scanned: 516  ·  Errors: 0 (whole project checks E1 to E7 included)  ·  Warnings: 27

## Errors

none

## Warnings

| Check | Element | Problem |
|---|---|---|
| W5 | TASK-103 | -> RISK-003 in_review |
| W5 | TASK-103 | -> ADD-022 in_review |
| W5 | TASK-102 | -> SR-017 in_review |
| W5 | TASK-102 | -> RISK-003 in_review |
| W5 | TASK-102 | -> RISK-001 draft |
| W5 | TASK-102 | -> ADD-022 in_review |
| W5 | TASK-100 | -> ADD-021 in_review |
| W5 | TASK-245 | -> SR-017 in_review |
| W5 | TASK-245 | -> ADD-021 in_review |
| W5 | TASK-245 | -> ADD-022 in_review |
| W5 | TASK-245 | -> ADD-026 in_review |
| W5 | TASK-243 | -> SR-017 in_review |
| W5 | TASK-243 | -> RISK-003 in_review |
| W5 | TASK-243 | -> ADD-022 in_review |
| W5 | TASK-248 | -> ADD-022 in_review |
| W5 | TASK-248 | -> SOUP-039 in_review |
| W5 | TASK-101 | -> SR-017 in_review |
| W5 | TASK-101 | -> RISK-001 draft |
| W5 | TASK-101 | -> ADD-021 in_review |
| W5 | TASK-101 | -> TS-019 in_review |
| W5 | SR-018 | -> RISK-003 in_review |
| W5 | TASK-242 | -> SR-017 in_review |
| W5 | TASK-242 | -> RISK-003 in_review |
| W5 | TASK-242 | -> ADD-022 in_review |
| W5 | TASK-244 | -> SR-017 in_review |
| W5 | TASK-244 | -> TS-019 in_review |
| W5 | TS-010 | -> SR-017 in_review |

All are W5 (an approved element linking to a `draft` or `in_review` element, here the records TASK-246 returned to review: RISK-001, RISK-003, TS-011, TS-019 to TS-021, TASK-246, TASK-247, SOUP-039, SOUP-045) and are expected until QA and the owner approve them. No W1 (every SR in scope has a TS) and no W3 (RISK-001 and RISK-003 have `mitigates` links).
