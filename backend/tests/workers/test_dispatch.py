"""TASK-265 (ADR-0028): `enqueue_after_commit` sends once, after the commit, never on rollback."""

from __future__ import annotations

import logging
from unittest.mock import MagicMock

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session
from testcontainers.postgres import PostgresContainer

from app.workers.dispatch import enqueue_after_commit
from postgres_image import POSTGRES_IMAGE


def test_nothing_is_sent_before_the_commit_and_one_call_after() -> None:
    task, session = MagicMock(), Session()
    enqueue_after_commit(session, task, "id-1", "second")
    task.delay.assert_not_called()
    session.commit()
    task.delay.assert_called_once_with("id-1", "second")
    session.commit()  # a later commit of the same session does not send it again
    task.delay.assert_called_once()


def test_a_rollback_drops_the_call_for_good() -> None:
    task, session = MagicMock(), Session(bind=create_engine("sqlite://"))
    session.execute(text("SELECT 1"))  # a transaction is open, so there is something to roll back
    enqueue_after_commit(session, task, "id-1")
    session.rollback()
    session.commit()
    task.delay.assert_not_called()


def test_each_registration_is_sent_once() -> None:
    first, second, session = MagicMock(), MagicMock(), Session()
    enqueue_after_commit(session, first, "a")
    enqueue_after_commit(session, second, "b")
    session.commit()
    first.delay.assert_called_once_with("a")
    second.delay.assert_called_once_with("b")


def test_a_broker_failure_is_logged_with_the_identifier_only_and_does_not_raise(
    caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(logging.getLogger("app.workers.dispatch"), "disabled", False)
    task, session = MagicMock(), Session()
    task.name = "mail.task"
    task.delay.side_effect = RuntimeError("redis://:hunter2@broker:6379/0 unreachable")
    enqueue_after_commit(session, task, "id-1", "SECRET-ENVELOPE")
    with caplog.at_level(logging.WARNING, logger="app.workers.dispatch"):
        session.commit()  # does not raise
    records = [r for r in caplog.records if r.name == "app.workers.dispatch"]
    assert len(records) == 1 and records[0].levelno == logging.WARNING
    assert "id-1" in records[0].getMessage() and records[0].exc_info is None
    assert "hunter2" not in caplog.text and "SECRET-ENVELOPE" not in caplog.text


@pytest.fixture(scope="module")
def pg_engine():
    with PostgresContainer(POSTGRES_IMAGE) as container:
        engine = create_engine(container.get_connection_url())
        yield engine
        engine.dispose()


def test_a_released_savepoint_sends_nothing_when_the_outer_transaction_rolls_back(
    pg_engine,
) -> None:
    task = MagicMock()
    with Session(bind=pg_engine) as session:
        session.execute(text("SELECT 1"))
        enqueue_after_commit(session, task, "id-1")
        with session.begin_nested():
            session.execute(text("SELECT 1"))
        task.delay.assert_not_called()  # the savepoint was released, nothing is committed yet
        session.rollback()
    task.delay.assert_not_called()


def test_a_rolled_back_savepoint_does_not_drop_the_send_of_the_outer_commit(pg_engine) -> None:
    task = MagicMock()
    with Session(bind=pg_engine) as session:
        session.execute(text("SELECT 1"))
        enqueue_after_commit(session, task, "id-1")
        savepoint = session.begin_nested()
        session.execute(text("SELECT 1"))
        savepoint.rollback()
        session.commit()
    task.delay.assert_called_once_with("id-1")
