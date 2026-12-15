---
id: SR-020
type: software-requirement
title: Responsive layout across devices
status: approved
version: "1.2"
author: Carlos Santiago Liceras
created: "2026-07-07"
updated: "2026-12-15"
approved_by: Carlos Santiago Liceras
approved_on: "2026-12-15"
approved_digest: 7111fcd0edcb256051195d862702dfea098e1ff0ead9dc832c0cb6e9f7880e57
approval_note: self-approved
links:
  - target: RR-009
    relation: satisfies
  - target: NFR-003
    relation: derives_from
tags: []
---

## Summary

The system shall present a responsive layout that adapts to desktop, tablet, and phone viewports so core workflows remain usable on each.

## Description

This requirement implements device compatibility. The interface uses responsive design to reflow content for desktop, tablet, and phone widths. Primary content does not require horizontal scrolling, and interactive controls remain reachable and adequately sized on small screens. Core workflows are operable on each form factor. The minimum target size is that of WCAG 2.2 Success Criterion 2.5.8 (Target Size (Minimum), level AA); the design system's own target of 44 by 44 CSS px (ADD-001) is stricter and meets it. §5.2.2 category f (usability).

## Acceptance Criteria

1. The layout adapts at defined breakpoints for phone, tablet, and desktop without horizontal scrolling of primary content.
2. Core workflows (login, profile, clinical entry view/create, appointment view, DICOM viewer) are operable on a representative phone, tablet, and desktop.
3. Every interactive control in the core workflows of criterion 2 has a target of at least 24 by 24 CSS pixels or, if its target is smaller, is spaced so that a circle of 24 CSS pixels diameter centred on its target's bounding box does not intersect another target or the circle of another undersized target (WCAG 2.2 Success Criterion 2.5.8, spacing exception). At the phone, tablet and desktop breakpoints of criterion 1, no interactive control is clipped or covered by another element.

## Origin Requirement

Derived from: Non-Functional Requirement NFR-003 "Device and responsive compatibility".

## Risk Analysis

### Rationale

A responsive interface lets patients and mobile clinicians use the platform and prevents small-screen usability errors.

### Potential Risks

- User risk: an unusable mobile layout excludes users.
- Safety risk: clipped/unreachable controls could cause errors.

### Control Measures

- Implement and verify responsive breakpoints; test core workflows on representative device sizes.
- Measure each control's target size, or its spacing, against the 24 by 24 CSS px minimum, and check at each breakpoint that no control is clipped or covered (criterion 3; TS-012).

## Version history

- 1.1 (2026-09-17) — Added `satisfies` link to RR-009 (regulatory requirements
  extracted from the NFRs with clause citations). Traceability only: the requirement content is
  unchanged, so the existing approval stands.
- 1.2 (2026-12-14) — Content change, so the approval is cleared and the record returns to review (CR-012 D-16, GitHub sancharly/medhub#30). AC 3: "a minimum touch target size" replaced by the objective minimum of WCAG 2.2 SC 2.5.8 (24 by 24 CSS px, or the SC's spacing exception); "not clipped on small screens" stated per breakpoint and as "clipped or covered by another element". Reason: AC 3 named no size and could not be verified objectively (TASK-111 findings, PRB-121).
