---
id: "TASK-257"
type: task
title: "SOUP, end-of-support and tool review for the release"
status: draft
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-11"
updated: "2026-12-11"
links:
  - target: "SR-028"
    relation: implements
  - target: "RISK-010"
    relation: mitigates
  - target: "RISK-012"
    relation: mitigates
  - target: "CR-012"
    relation: relates_to
  - target: "PRB-051"
    relation: relates_to
  - target: "SOUP-036"
    relation: relates_to
tags: ["phase:9-integration-system-testing-compliance", "issue:30", "cr:CR-012", "soup", "release", "control:protective"]
---

# TASK-257 — SOUP, end-of-support and tool review for the release

- **Software item / unit:** all SOUP; PLAN-002, PLAN-003
- **Implements:** SR-028 (verification); §7.1.2, §8.1.2
- **Mitigates:** RISK-010, RISK-012
- **Depends on:** TASK-255 (lockfiles and CI final)
- **Size:** M (records)
- **Needs:** outbound web access to the projects' public advisory pages

## Objective

Every SOUP record matches what is built, has a review dated for this release, and has at least 12 months of support left or a recorded reason.

## Implementation detail

- Compare each non-obsolete record's version with the lockfiles and image digests; freeze the list for REL-001.
- SeaweedFS (SOUP-036) is to be reviewed monthly; the last review is 2026-10-30, so November was missed. Review now and record the gap.
- PRB-051: the end-of-support date, 2026-11-01, has passed. Record the reason for shipping it (D-4) or return it to the human.
- Support ending within 12 months of the release: one PRB for all affected items. Do not upgrade here.

## Files likely touched

- `docs/soup/*.md`, PRB-051, at most one new PRB

## Acceptance criteria

- [ ] No version differs from the build.
- [ ] Every review is dated after the last SOUP change and names its source.
- [ ] Every item with under 12 months of support has a PRB or recorded reason.

## Verification

A script comparing the records with `backend/uv.lock`, `frontend/package-lock.json` and the Compose digests; `pip-audit`, `npm audit`.

## Version history

- 1.0 (2026-12-11) — Created at the Plan stage of CR-012 (GitHub sancharly/medhub#30).
