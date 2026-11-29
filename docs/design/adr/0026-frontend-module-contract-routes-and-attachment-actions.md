# ADR-0026: A frontend module contributes routes and attachment actions; the registry is the only integration point

## Status

Accepted (2026-11-27, accepted by the project owner at the phase 8 plan gate, GitHub sancharly/medhub#29).
Proposed the same day by the Software Architect role (viewer phase Plan stage).
Amends the frontend half of [ADR-0005](0005-plugin-module-mechanism.md) and the planned
`FrontendModule` of [12-interfaces.md](../12-interfaces.md) §12.2, which give a module one global
`navItem` and one `lazyComponent`: from this ADR a module contributes routes and attachment actions, and
`navItem` is optional. ADR-0005's backend contract and enablement model are unchanged. ADR-0005 and §12.2
carry a dated note pointing here; §12.2's text, ADD-021 and arc42 section 5 are rewritten in TASK-245.

## Context

- ADR-0005 and §12.2 plan `FrontendModule { moduleKey, navItem, lazyComponent }` and a nav item shown
  when `moduleKey ∈ GET /me/modules`. Nothing of it is built (PRB-091; ADD-021 1.5).
- The only module, the DICOM viewer, has nothing to show without a study: it is opened from a DICOM
  attachment of a clinical entry. SR-015 AC 5 already names "the DICOM viewer link on an attachment" as
  the module-dependent UI, and SR-017 AC 11 requires that any control opening the viewer opens the
  in-app viewer and uses only the module endpoint. A global "DICOM Viewer" nav entry would open an empty
  page.
- SR-016 AC 1: a module is added without modifying existing modules' code. AC 2: an enabled module is
  presented in the application's navigation/UI.
- `useMyModules()` (ADD-021, SR-015 AC 5) is the one reader of `GET /me/modules`; it keeps the last
  known list on a failed refetch (RISK-004).
- Every route in `App.tsx` has a role entry in `routeRoles.ts` (TASK-142); module routes are gated by
  group enablement, not by role (SR-015).
- The initial payload budget leaves about 4.5 kB gzip (SR-026 AC 7).

## Decision

1. **Contract** (`frontend/src/modules/registry/types.ts`):

   ```ts
   interface FrontendModule {
     moduleKey: string;                  // equals the backend manifest key
     routes: ModuleRoute[];              // mounted under /modules/<moduleKey>/
     attachmentActions?: AttachmentAction[];
     navItem?: NavItem;                  // optional global entry; the DICOM viewer has none
   }
   interface ModuleRoute {
     path: string;                       // relative to /modules/<moduleKey>/
     lazyComponent: () => Promise<{ default: React.ComponentType }>;
   }
   interface AttachmentAction {
     label: string;                      // e.g. "Open in viewer"
     appliesTo: (a: Attachment) => boolean;   // e.g. contentType === "application/dicom"
     to: (a: Attachment, ctx: { entryId: string }) => string; // in-app route, never an API URL
   }
   interface ModuleRegistry {
     register(module: FrontendModule): void;   // duplicate moduleKey throws
     list(): readonly FrontendModule[];
   }
   ```

2. **One composition point.** `frontend/src/modules/registerModules.ts` is the only file that imports
   module descriptors and calls `register`. Adding a module is a new folder plus one line there; no core
   or other module file changes (SR-016 AC 1). A module descriptor (`<module>/descriptor.ts`) imports no
   module implementation; its `lazyComponent` is a dynamic `import()`.
3. **Gating in the shell, from `useMyModules()` only.** The shell mounts `/modules/<key>/*` routes from
   `registry.list()`; each is wrapped in a `ModuleGate` that renders the route only when `moduleKey` is in
   the user's module list, a "module not available" page when it is not, and nothing while the list has
   never loaded (fail closed). Attachment actions and nav items are filtered the same way. The server
   guard stays the control (SR-015 AC 3; `ModuleAccessGuard`); the client gate is defence in depth and
   convenience (RISK-001, RISK-004).
4. **Core consumes the registry, not modules.** `AttachmentItem` (SI-FE-CORE) renders, next to Download,
   the actions of enabled modules whose `appliesTo` matches. Core imports `modules/registry`, never a
   module folder; the module-boundary rule of TASK-223 is extended to the frontend: only
   `registerModules.ts` imports from a module folder, and a module folder imports only `modules/registry`,
   `api`, and shared `core` UI primitives (checked by a test).
5. **Lazy module routes reuse `lazyRoute`** (`frontend/src/core/error/lazyRoute.tsx`), so a failed chunk
   load shows the existing retry surface (SR-027 AC 3).
6. **Module routes are outside `routeRoles`.** `routeRoles` keeps covering core routes; module routes are
   covered by the module gate. The `App.test.tsx` route-inventory check is adjusted to recognise
   `/modules/*` as registry-owned.

## Consequences

### Positive

- The viewer appears where it is used (on the attachment), so SR-015 AC 5 and SR-017 AC 11 have one
  concrete, testable control; SR-016 AC 2 is met by "navigation/UI".
- A future module that is a page of its own still uses `navItem`; one that acts on attachments needs no
  shell change.
- The registry and descriptors are a few hundred bytes; module code stays in lazy chunks.

### Negative

- Core (`AttachmentItem`) now depends on the registry, so a registry defect can hide the action for every
  module; covered by component tests and by Download always staying (SR-017 AC 11).
- §12.2 and ADR-0005's "renders `navItem`" wording change; ADD-021, 05 and 12 are updated in TASK-245.
- `appliesTo` decides by content type, which the uploader declares; a mislabelled DICOM file gets no
  action (it stays downloadable) and a non-DICOM file labelled `application/dicom` is refused by the
  backend content check and the viewer's parse.

### Neutral

- Roles are not part of the contract: a module enabled for a group is usable by every member, as the
  backend gate already decides.

## Alternatives considered

- **Global nav item only (ADR-0005 as written).** Rejected: the viewer has no content without a study,
  and the attachment link of SR-015 AC 5 would still need a second, ad-hoc integration in core.
- **Hard-coded viewer link in `AttachmentItem` (the pre-CR-008 shape).** Simplest. Rejected: it is the
  core-edits-per-module pattern SR-016 AC 1 forbids, and it is what CR-008 removed.
- **Module-declared roles in the contract.** Rejected: a second, client-only authorization rule that the
  server does not share.

## References

- Requirements: SR-015 (AC 3, AC 5), SR-016 (AC 1 to AC 4), SR-017 (AC 11), SR-026 (AC 7), SR-027 (AC 3)
- Risks: RISK-001, RISK-004, RISK-003
- Records: ADD-021, ADD-022, PRB-091, TASK-100, TASK-101, TASK-223, TASK-245
- Related: ADR-0003, ADR-0005, ADR-0025
