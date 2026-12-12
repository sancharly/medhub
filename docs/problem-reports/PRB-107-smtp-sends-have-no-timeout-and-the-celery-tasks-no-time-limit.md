---
id: "PRB-107"
type: problem-report
title: "smtplib connections have no timeout and the e-mail Celery tasks have no time limit"
status: open
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-12-12"
updated: "2026-12-12"
criticality: major
links:
  - target: "TASK-253"
    relation: relates_to
  - target: "CR-012"
    relation: relates_to
  - target: "RISK-008"
    relation: relates_to
tags: ["worker", "smtp", "availability", "found-in:TASK-253"]
---

# PRB-107 — smtplib connections have no timeout and the e-mail Celery tasks have no time limit

## Observed

Found by the TASK-253 QA review (M-3 probe). `_send_smtp` in `backend/app/workers/email_tasks.py` opens `smtplib.SMTP(...)`
and `smtplib.SMTP_SSL(...)` with no `timeout` argument, so a connect or a read waits as long as the operating system lets
it. The tasks (`send_activation_email`, `send_erasure_code_email`, `send_appointment_notification`) set no Celery
`soft_time_limit` or `time_limit`. A probe against a listener that accepts the connection and never sends a banner stayed
blocked for more than 15 s.

## Impact

A stalled SMTP server holds a Celery worker process for each e-mail task it receives, with no bound. With the worker's
concurrency reached, no further task runs: activation links, erasure retrieval codes (SR-024 AC 6) and appointment
notifications are delayed or never sent until the server answers or the worker restarts. Retries (`_MAX_RETRIES`) do not
help, since the first attempt never returns. Since TASK-253 (M-3) the appointment task no longer holds account locks while
it sends, so an erasure is not held up by it; the e-mail path itself is.

## Investigation

`smtplib.SMTP(host, port)` defaults to `socket._GLOBAL_DEFAULT_TIMEOUT` (no timeout). The Celery `shared_task` options
carry retry settings only.

## Safety evaluation

No clinical data is exposed or altered, and a stalled mail server does not change what the application stores. The harm is
availability of the notification channel, including the code an erased user needs to retrieve the anonymized dataset
within five years (a cause under RISK-008, personal-data lifecycle failure). Criticality `major` by that impact on SR-024 AC 6 and SR-035; the human sets the final criticality.

## Resolution

Not fixed here. Pass a timeout (for example 10 s) to every `smtplib` constructor from a setting, and give the three tasks a
`soft_time_limit` and `time_limit` above the sum of the SMTP timeouts. Test with a listener that never answers.

## Version history

- 1.0 (2026-12-12) — Raised during TASK-253 (QA round 1, M-3). `open`.
