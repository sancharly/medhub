# ADR-0028: Best-effort mail tasks are queued after the request commits

## Status

Accepted (2026-12-14, by the human at the CR-012 plan gate, D-16). Proposed the same day (Software Architect role, CR-012, PRB-113, TASK-265).

## Context

PRB-113: `AccountService.create` (`backend/app/identity/account_service.py:111`), the activation resend (`backend/app/identity/activation.py:146`) and `AppointmentService.create` (`backend/app/appointments/service.py:72`) call `.delay()` inside the request's transaction. `get_db` commits only when the endpoint has returned (ADR-0023). A worker that picks the task up first reads no row, logs a warning and returns without a retry, so the mail is lost. On a started stack, one account in four made one after the other lost its activation mail, and almost all made at the same time did.

These three tasks are best effort: if the broker cannot be reached the request still succeeds and the administrator resends (SR-033 AC 7). The erasure code mail is different: it must be queued before the commit so that a broker failure rolls the erasure back (SR-024 AC 6), and its task waits for the dataset row to be visible (TASK-228, PRB-083). That pattern stays as it is.

## Decision

1. A small helper, `enqueue_after_commit(session, task, *args)`, registers the call on the request's SQLAlchemy session (`after_commit` event, once). The task is sent only after the transaction has committed; on rollback the registration is dropped and nothing is sent.
2. A failure to reach the broker inside the hook is caught and logged with the identifier only (as today, TASK-207), so a committed request is never turned into a 5xx.
3. The three best-effort sites use the helper: activation on creation, activation resend, appointment notification. The erasure code mail and the session-kill propagation (which does not read the database) are unchanged.
4. The worker tasks keep their "not found" branch, now for a row deleted between the commit and the task; it stays a warning without a retry.

## Consequences

- **Gained:** a task never runs before the data it reads is committed, and a rolled-back request sends no mail (today a rolled-back resend can still e-mail a token that was never stored, a dead link).
- **Given up:** if the process dies between the commit and the send, or the broker is down at that moment, the mail is lost, as it is today; the warning in the log and the resend remain the remedy. No delivery guarantee is added.
- **Cost:** one helper of a few lines and its tests; the three call sites change by one line each. Unit tests that patch `.delay` must now commit (or trigger the hook) to see the call.

## Alternatives considered

- **Retry in the worker while the row is not visible** (the TASK-228 pattern). Rejected for these tasks: it cannot tell "not yet committed" from "rolled back" except by waiting, so a rolled-back creation is mailed late or dropped after the retries, and every task carries timing constants.
- **A database outbox for mail** (as ADR-0027 does for files). Rejected for now: it would guarantee delivery through broker outages, but it adds a table, a loop and a migration for a best-effort path that already has a manual remedy. Reconsider if RISK-009 is re-scored upward.
- **Commit inside the service before `.delay()`.** Rejected: it breaks the one-transaction-per-request rule of ADR-0023 and the audit row would no longer be in the same transaction.
