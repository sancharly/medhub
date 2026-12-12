"""TASK-253 (CR-012): the files of an erased patient are deleted, and late writes are refused.

SR-024 AC 9, SR-040 AC 3, ADR-0027, TS-004. The database is a real PostgreSQL (testcontainers) with
the real repositories, services and ``create_app()`` with its own ``get_db``, so commits, rollbacks
and row locks are PostgreSQL's. The object store is ``FakeKeyStore``: these tests rest on a fake
store; the same drain against a real SeaweedFS is in tests/integration/test_object_store_erasure.py.
"""

from __future__ import annotations

import asyncio
import io
import logging
import threading
import time
import uuid
from datetime import UTC, datetime
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import select, text
from sqlalchemy.orm import Session, sessionmaker

import app.identity.object_deletion as od
import tests.api.test_erasure_rekeying as base
from app.api.errors import NotFoundError
from app.attachments.service import AttachmentService
from app.authz.service import AuthorizationService
from app.clinical.service import ClinicalDataService
from app.db.models.account import Account, AccountStatus
from app.db.models.attachment import Attachment
from app.db.models.clinical import ClinicalEntry
from app.db.models.notification import InAppNotification
from app.db.models.pending_object_deletion import PendingObjectDeletion
from app.db.repositories.account_repo import AccountRepository
from app.db.repositories.attachment_repo import AttachmentRepository
from app.db.repositories.clinical_repo import ClinicalRepository
from app.db.repositories.erasure_repo import ErasureRepository
from app.identity.erasure import retrieval_payload
from app.main import create_app
from tests.fake_key_store import DrainLoopThread, FakeKeyStore, wait_until

LOGGER = "app.identity.object_deletion"
World = base.World
_in_thread = base._in_thread
_DELAY = base._DELAY
# The fixtures of the TASK-116 test module: its PostgreSQL container, session factory and world
pg_engine = base.pg_engine
factory = base.factory
world = base.world


@pytest.fixture(autouse=True)
def _broker(request):
    """The erasure's e-mail goes to a broker that is not there: only ``.delay`` is replaced (once
    the world has bound the Celery app)."""
    if "world" not in request.fixturenames:
        yield
        return
    request.getfixturevalue("world")
    with patch(_DELAY):
        yield


def _pending(factory: sessionmaker[Session]) -> list[str]:
    with factory() as s:
        return list(s.scalars(select(PendingObjectDeletion.storage_key)))


def _pending_ids(factory: sessionmaker[Session]) -> list[uuid.UUID]:
    with factory() as s:
        return list(s.scalars(select(PendingObjectDeletion.id)))


def _add_pending(factory: sessionmaker[Session], keys: list[str]) -> None:
    with factory() as s:
        s.add_all(PendingObjectDeletion(storage_key=k) for k in keys)
        s.commit()


def _wait_for_lock_wait(pg_engine, timeout: float = 30) -> None:
    """Block until some backend waits on a lock (the thread under test has reached its wait)."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        with pg_engine.connect() as conn:
            if conn.execute(
                text("SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock'")
            ).scalar():
                return
        time.sleep(0.05)
    raise AssertionError("nothing waited on a lock")


# --- the erasure and the files -------------------------------------------------------------------


def test_after_an_erasure_the_patients_objects_are_gone_and_the_others_remain(
    world: World,
) -> None:
    """AC 1 (fake store): the background step after the response deletes the patient's files and
    the earlier pending file; the other patient's files stay; no pending row is left."""
    world.store.down = False

    with DrainLoopThread():
        assert world.erase(world.patient).status_code == 200
        assert wait_until(lambda: world.store.objects == set(world.other_keys))
        assert wait_until(lambda: _pending(world.factory) == [])

    assert world.store.objects == set(world.other_keys)
    assert not set(world.patient_keys) & world.store.objects
    assert _pending(world.factory) == []


def test_with_the_store_down_the_erasure_succeeds_and_logs_no_personal_data(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    """AC 2 (fake store): the erasure answers 200 and the rows stay; a failure is logged with the
    pending row's id and no key, patient id or file name."""
    before = set(world.store.objects)
    with caplog.at_level(logging.INFO), DrainLoopThread():
        response = world.erase(world.patient)
        assert wait_until(lambda: len(world.store.delete_calls) >= od.MAX_CONSECUTIVE_FAILURES)
        assert wait_until(lambda: "failed" in caplog.text)

    assert response.status_code == 200
    assert world.store.objects == before
    ids = _pending_ids(world.factory)
    assert len(ids) == len(world.patient_keys) + 1
    # the drain's own records (the test client logs the request URL, which holds the patient id)
    logged = "\n".join(r.getMessage() for r in caplog.records if r.name == LOGGER)
    assert any(str(i) in logged for i in ids)
    for secret in (*world.patient_keys, str(world.patient.id), "okonkwo", "attachments/"):
        assert secret not in logged


def test_the_files_are_deleted_once_the_store_returns_also_after_a_restart(
    world: World,
) -> None:
    """AC 2 (fake store): nothing is kept in memory, so a new loop (a restarted backend) finishes
    the work from the rows."""
    assert world.erase(world.patient).status_code == 200
    assert len(_pending(world.factory)) == len(world.patient_keys) + 1
    world.store.down = False

    async def restarted_backend() -> None:
        stop = asyncio.Event()
        task = asyncio.create_task(od.run_drain_loop(stop, interval=3600))
        for _ in range(100):
            if not _pending(world.factory):
                break
            await asyncio.sleep(0.05)
        await od.stop_drain_loop(stop, task)

    asyncio.run(restarted_backend())

    assert _pending(world.factory) == []
    assert world.store.objects == set(world.other_keys)


def test_a_rolled_back_erasure_deletes_nothing_from_the_store(world: World) -> None:
    """AC 3 (fake store): the erasure fails after it recorded the keys (the e-mail cannot be
    queued) and rolls back; the store sees no delete and no pending row of it exists."""
    world.store.down = False
    with DrainLoopThread():
        # the start-up pass deletes the earlier committed row; the erasure under test comes after
        assert wait_until(lambda: _pending(world.factory) == [])
        world.store.delete_calls.clear()
        before_objects = set(world.store.objects)
        before_pending = sorted(_pending(world.factory))

        with patch(_DELAY, side_effect=RuntimeError("broker down")):
            response = world.erase(world.patient)
        time.sleep(0.5)  # a pass woken by the request would have run by now

    assert response.status_code == 503
    assert world.store.delete_calls == []
    assert world.store.objects == before_objects
    assert sorted(_pending(world.factory)) == before_pending


def test_a_pass_while_an_erasure_is_uncommitted_sees_none_of_its_keys(world: World) -> None:
    """AC 3 (fake store): even a pass that runs while the erasure's transaction is open, and after
    it rolls back, deletes none of the keys it recorded: the rows exist for it only once committed.
    """
    world.store.down = False
    with world.factory() as erasing:
        ErasureRepository(erasing).add_pending_deletions(list(world.patient_keys))

        during = od.drain_pending_deletions(world.store)
        erasing.rollback()
    after = od.drain_pending_deletions(world.store)

    assert (during.deleted, after.deleted) == (1, 0)  # only the earlier committed row
    assert world.store.delete_calls == ["attachments/earlier-erasure/old.bin"]
    assert set(world.patient_keys) <= world.store.objects


# --- the drain -----------------------------------------------------------------------------------


def test_each_file_is_deleted_once_and_its_row_removed(factory) -> None:
    keys = [f"attachments/p/{i}/f.pdf" for i in range(5)]
    _add_pending(factory, keys)
    store = FakeKeyStore([*keys, "attachments/other/keep.pdf"])

    result = od.drain_pending_deletions(store)

    assert (result.deleted, result.failed) == (5, 0)
    assert sorted(store.delete_calls) == sorted(keys)
    assert store.objects == {"attachments/other/keep.pdf"}
    assert _pending(factory) == []


def test_a_missing_object_counts_as_deleted(factory) -> None:
    _add_pending(factory, ["attachments/p/gone.pdf"])

    result = od.drain_pending_deletions(FakeKeyStore())  # the store does not hold the key

    assert (result.deleted, result.failed) == (1, 0)
    assert _pending(factory) == []


def test_a_down_store_keeps_every_row_and_the_pass_stops_after_three_failures(
    factory, caplog: pytest.LogCaptureFixture
) -> None:
    keys = [f"attachments/{uuid.uuid4()}/x/secret-name-{i}.pdf" for i in range(6)]
    _add_pending(factory, keys)
    store = FakeKeyStore(keys, down=True)

    with caplog.at_level(logging.INFO, logger=LOGGER):
        result = od.drain_pending_deletions(store)

    assert (result.deleted, result.failed) == (0, od.MAX_CONSECUTIVE_FAILURES)
    assert len(store.delete_calls) == od.MAX_CONSECUTIVE_FAILURES
    assert sorted(_pending(factory)) == sorted(keys)
    assert "attachments/" not in caplog.text and "secret-name" not in caplog.text
    assert "ConnectionError" in caplog.text  # the class, not the text (which holds the key)
    assert "0 deleted, 3 failed" in caplog.text


def test_one_failing_file_does_not_hold_back_the_others(factory) -> None:
    keys = [f"attachments/p/{i}/f.pdf" for i in range(5)]
    _add_pending(factory, keys)
    store = FakeKeyStore(keys, failing=[keys[2]])

    result = od.drain_pending_deletions(store)

    assert (result.deleted, result.failed) == (4, 1)
    assert _pending(factory) == [keys[2]]
    assert store.objects == {keys[2]}


def test_a_database_failure_is_logged_not_raised(caplog: pytest.LogCaptureFixture) -> None:
    with (
        patch.object(od.db_session, "get_engine", side_effect=RuntimeError("secret detail")),
        caplog.at_level(logging.ERROR, logger=LOGGER),
    ):
        result = od.drain_pending_deletions(FakeKeyStore())

    assert (result.deleted, result.failed) == (0, 0)
    assert "RuntimeError" in caplog.text and "secret detail" not in caplog.text


def test_two_passes_at_once_delete_each_object_once_without_error(factory) -> None:
    """AC 4: two passes (two connections, as two processes) race over 10 rows with a slow store;
    every key is deleted exactly once, and neither pass fails."""
    keys = [f"attachments/p/{i}/f.pdf" for i in range(10)]
    _add_pending(factory, keys)
    store = FakeKeyStore(keys, delay=0.05)
    results: list[od.DrainResult] = []
    threads = [
        threading.Thread(target=lambda: results.append(od.drain_pending_deletions(store)))
        for _ in range(2)
    ]
    for t in threads:
        t.start()
    for t in threads:
        t.join(60)

    assert sorted(store.delete_calls) == sorted(keys)
    assert sum(r.deleted for r in results) == 10 and sum(r.failed for r in results) == 0
    assert all(r.deleted > 0 for r in results)  # both took part
    assert _pending(factory) == []


def test_a_row_another_process_holds_is_skipped_not_waited_for(factory) -> None:
    """AC 4: a row claimed by another pass is skipped (SKIP LOCKED): this pass deletes the rest and
    finishes while the claim is still held; the claimed row is left to its holder."""
    keys = ["attachments/p/held.pdf", "attachments/p/free.pdf"]
    _add_pending(factory, keys)
    store = FakeKeyStore(keys)
    with factory() as holder:
        holder.execute(
            select(PendingObjectDeletion)
            .where(PendingObjectDeletion.storage_key == keys[0])
            .with_for_update()
        ).scalar_one()
        done: list[od.DrainResult] = []
        thread = threading.Thread(target=lambda: done.append(od.drain_pending_deletions(store)))
        thread.start()
        thread.join(10)
        finished = not thread.is_alive()
        holder.rollback()
    thread.join(10)

    assert finished, "the pass waited for a row another process holds"
    assert store.delete_calls == [keys[1]]
    assert _pending(factory) == [keys[0]]


def test_a_stop_request_ends_the_pass_between_rows(factory) -> None:
    keys = [f"attachments/p/{i}/f.pdf" for i in range(4)]
    _add_pending(factory, keys)
    store = FakeKeyStore(keys)

    result = od.drain_pending_deletions(store, should_stop=lambda: len(store.delete_calls) >= 1)

    assert result.deleted == 1 and len(_pending(factory)) == 3


# --- the loop in the lifespan --------------------------------------------------------------------


@pytest.mark.asyncio
async def test_the_loop_drains_at_once_then_at_each_interval_and_stops_cleanly() -> None:
    calls: list[float] = []

    def drain(store, should_stop) -> od.DrainResult:
        calls.append(time.monotonic())
        return od.DrainResult(0, 0)

    with patch.object(od, "drain_pending_deletions", drain):
        stop = asyncio.Event()
        task = asyncio.create_task(od.run_drain_loop(stop, interval=0.05))
        await asyncio.sleep(0.4)
        started = time.monotonic()
        await od.stop_drain_loop(stop, task)

    assert len(calls) >= 3  # at once, then every interval
    assert task.done() and not task.cancelled() and time.monotonic() - started < 1


@pytest.mark.asyncio
async def test_a_failing_pass_does_not_end_the_loop(caplog: pytest.LogCaptureFixture) -> None:
    calls = 0

    def drain(store, should_stop) -> od.DrainResult:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise OSError("store down: http://store/b/attachments/x")
        return od.DrainResult(1, 0)

    with patch.object(od, "drain_pending_deletions", drain), caplog.at_level(logging.ERROR):
        stop = asyncio.Event()
        task = asyncio.create_task(od.run_drain_loop(stop, interval=0.05))
        await asyncio.sleep(0.3)
        await od.stop_drain_loop(stop, task)

    assert calls >= 2
    assert "OSError" in caplog.text and "attachments/x" not in caplog.text


@pytest.mark.asyncio
async def test_a_long_interval_does_not_delay_shutdown() -> None:
    with patch.object(od, "drain_pending_deletions", lambda s, should_stop: od.DrainResult(0, 0)):
        stop = asyncio.Event()
        task = asyncio.create_task(od.run_drain_loop(stop, interval=3600))
        await asyncio.sleep(0.1)
        started = time.monotonic()
        await od.stop_drain_loop(stop, task)

    assert task.done() and time.monotonic() - started < 1


@pytest.mark.asyncio
async def test_start_up_and_shutdown_do_not_wait_for_a_store_that_hangs(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The lifespan starts the loop as a task: a pass stuck on the store neither delays start-up
    nor, past the grace period, shutdown; the event loop keeps answering meanwhile."""
    release = threading.Event()
    entered = threading.Event()

    def hanging(store, should_stop) -> od.DrainResult:
        entered.set()
        release.wait(30)
        return od.DrainResult(0, 0)

    monkeypatch.setattr(od, "_STOP_GRACE_SECONDS", 0.2)
    app = create_app()
    began = time.monotonic()
    try:
        with (
            patch.object(od, "drain_pending_deletions", hanging),
            patch("app.modules.discovery.discover_modules", return_value=[]),
        ):
            async with app.router.lifespan_context(app):
                assert time.monotonic() - began < 5  # start-up completed
                for _ in range(100):
                    if entered.is_set():
                        break
                    await asyncio.sleep(0.05)
                assert entered.is_set()  # the first pass runs at start-up, off the event loop
                await asyncio.sleep(0)  # the loop is responsive
                left = time.monotonic()
            assert time.monotonic() - left < 5  # shutdown completed with the pass still stuck
    finally:
        release.set()


# --- late writes ---------------------------------------------------------------------------------


class _PutStore:
    """What ``AttachmentService.store`` calls on the store: records writes."""

    def __init__(self) -> None:
        self.puts: list[str] = []
        self.deleted: list[str] = []

    def put_object(self, key, fileobj, size, content_type) -> None:
        self.puts.append(key)

    def delete_object(self, key) -> None:
        self.deleted.append(key)


def _services(session: Session, store: _PutStore):
    consent = MagicMock()
    consent.has_active_grant.return_value = True
    authz = AuthorizationService(consent, MagicMock())
    clinical = ClinicalDataService(ClinicalRepository(session), MagicMock(), authz)
    attachments = AttachmentService(
        AttachmentRepository(session), ClinicalRepository(session), MagicMock(), authz, store
    )
    return clinical, attachments


def test_an_entry_for_an_erased_patient_is_refused(world: World) -> None:
    """AC 5, H-1: a doctor whose consent survives the erasure cannot create an entry."""
    assert world.erase(world.patient).status_code == 200
    with world.factory() as s:
        clinical, _ = _services(s, _PutStore())
        with pytest.raises(NotFoundError):
            clinical.create_entry(world.doctor, world.patient.id, datetime.now(UTC), "late")
        s.commit()
        assert (
            s.scalars(
                select(ClinicalEntry).where(ClinicalEntry.patient_id == world.patient.id)
            ).all()
            == []
        )


def test_an_entry_that_waits_for_a_running_erasure_is_refused_when_it_commits(
    world: World, pg_engine
) -> None:
    """AC 5, H-1: the erasure holds the account row (paused after it read the entries); the doctor's
    request waits on the same row and, once the erasure committed, sees DELETED and is refused. A
    plain read of the status would see ACTIVE and let the insert through behind the erasure."""
    pause = base._Pause()
    outcome: dict[str, object] = {}

    def create() -> None:
        with world.factory() as s:
            clinical, _ = _services(s, _PutStore())
            try:
                clinical.create_entry(world.doctor, world.patient.id, datetime.now(UTC), "late")
                s.commit()
            except Exception as exc:  # noqa: BLE001 - checked below
                outcome["error"] = exc

    with pause.installed():
        erasing, box = _in_thread(lambda: world.erase(world.patient))
        assert pause.reached.wait(30)
        writer = threading.Thread(target=create)
        writer.start()
        _wait_for_lock_wait(pg_engine)
        assert writer.is_alive(), "the write did not wait for the erasure"
        pause.resume.set()
        erasing.join(30)
        writer.join(30)

    assert box["response"].status_code == 200, box
    assert isinstance(outcome.get("error"), NotFoundError), outcome
    with world.factory() as s:
        assert (
            s.scalars(
                select(ClinicalEntry).where(ClinicalEntry.patient_id == world.patient.id)
            ).all()
            == []
        )


def test_an_upload_refused_after_the_erasure_leaves_no_object(world: World) -> None:
    """AC 5, H-1: the upload read the entry before the erasure committed, then waits for nothing:
    its lock finds the account DELETED and it is refused before any byte reaches the store."""
    reached, resume = threading.Event(), threading.Event()
    original = ClinicalRepository.lock_patient_for_write

    def paused(self_, patient_id):
        reached.set()
        assert resume.wait(30)
        return original(self_, patient_id)

    store = _PutStore()
    outcome: dict[str, object] = {}

    def upload() -> None:
        with world.factory() as s:
            _, attachments = _services(s, store)
            try:
                attachments.store(
                    world.doctor,
                    world.patient_entries[0],
                    "late.pdf",
                    "application/pdf",
                    io.BytesIO(b"late file"),
                )
                s.commit()
            except Exception as exc:  # noqa: BLE001 - checked below
                outcome["error"] = exc

    with patch.object(ClinicalRepository, "lock_patient_for_write", paused):
        thread = threading.Thread(target=upload)
        thread.start()
        assert reached.wait(30)
        assert world.erase(world.patient).status_code == 200
        resume.set()
        thread.join(30)

    assert isinstance(outcome.get("error"), NotFoundError), outcome
    assert store.puts == [] and store.deleted == []


def test_an_entry_and_a_file_committed_before_the_erasures_lock_are_included(
    world: World, pg_engine
) -> None:
    """AC 5: a doctor's entry and upload are in progress when the erasure starts. The erasure waits
    for them (the account lock), then reads them: the text is in the dataset, the file's key is
    pending and its file is deleted, and nothing of them is left."""
    world.store.down = False
    uploaded = _PutStore()
    with world.factory() as writer:
        clinical, attachments = _services(writer, uploaded)
        entry = clinical.create_entry(
            world.doctor, world.patient.id, datetime(2025, 6, 1, tzinfo=UTC), "late entry text"
        )
        attachments.store(
            world.doctor, entry.id, "late.pdf", "application/pdf", io.BytesIO(b"late file")
        )
        late_key = uploaded.puts[0]
        world.store.objects.add(late_key)

        thread, box = _in_thread(lambda: world.erase(world.patient))
        _wait_for_lock_wait(pg_engine)
        assert thread.is_alive(), "the erasure did not wait for the write in progress"
        with DrainLoopThread():
            writer.commit()
            thread.join(30)
            assert wait_until(lambda: late_key not in world.store.objects)

    assert box["response"].status_code == 200, box
    with world.factory() as s:
        dataset = s.scalars(select(Account).where(Account.id == world.patient.id)).one()
        assert dataset.status == AccountStatus.DELETED
        assert (
            s.scalars(select(ClinicalEntry).where(ClinicalEntry.patient_id == dataset.id)).all()
            == []
        )
        assert s.scalars(select(Attachment).where(Attachment.patient_id == dataset.id)).all() == []
        from app.db.models.anonymized_dataset import AnonymizedDataset  # noqa: PLC0415

        texts = [
            e["text"]
            for d in s.scalars(select(AnonymizedDataset))
            for e in retrieval_payload(d)["clinical_entries"]
        ]
    assert "late entry text" in texts
    assert late_key not in world.store.objects
    assert _pending(world.factory) == []


# --- appointment notifications (TASK-116 QA L-6) -------------------------------------------------


def _run_notification(appointment_id: uuid.UUID) -> MagicMock:
    import app.workers.email_tasks as et  # noqa: PLC0415

    with patch.object(et, "_send_smtp") as smtp:
        et.send_appointment_notification.run(str(appointment_id))  # type: ignore[attr-defined]
    return smtp


def _notifications_of(factory, appointment_id: uuid.UUID) -> int:
    with factory() as s:
        return len(
            s.scalars(
                select(InAppNotification).where(InAppNotification.appointment_id == appointment_id)
            ).all()
        )


def _make_deleted(s: Session, who: uuid.UUID) -> None:
    account = AccountRepository(s).get_by_id_for_update(who)
    assert account is not None
    account.status = AccountStatus.DELETED
    account.first_name = None
    s.flush()
    ErasureRepository(s).delete_notifications_of_appointments_of(who)


@pytest.mark.parametrize("erased", ["patient", "doctor"])
def test_no_notification_is_stored_for_an_already_erased_account(world: World, erased: str) -> None:
    appt = world.patient_appointments[0]
    with world.factory() as s:
        _make_deleted(s, getattr(world, erased).id)
        s.commit()
    assert _notifications_of(world.factory, appt) == 0

    smtp = _run_notification(appt)

    assert _notifications_of(world.factory, appt) == 0
    smtp.assert_not_called()


@pytest.mark.parametrize("erased", ["patient", "doctor"])
def test_no_notification_is_stored_when_the_insert_waited_for_the_erasure(
    world: World, pg_engine, erased: str
) -> None:
    """The task reaches the account while an erasure holds it; it waits, then sees the committed
    DELETED status and stores nothing (the erasure's delete of notifications ran before it)."""
    appt = world.patient_appointments[0]
    holder: dict[str, object] = {}

    def task() -> None:
        holder["smtp"] = _run_notification(appt)

    with world.factory() as erasing:
        _make_deleted(erasing, getattr(world, erased).id)
        thread = threading.Thread(target=task)
        thread.start()
        _wait_for_lock_wait(pg_engine)
        assert thread.is_alive()
        erasing.commit()
        thread.join(30)

    assert not thread.is_alive()
    assert _notifications_of(world.factory, appt) == 0
    holder["smtp"].assert_not_called()  # type: ignore[attr-defined]


def test_a_notification_for_two_live_accounts_is_still_stored(world: World) -> None:
    appt = world.patient_appointments[0]
    before = _notifications_of(world.factory, appt)

    smtp = _run_notification(appt)

    assert _notifications_of(world.factory, appt) == before + 1
    smtp.assert_called_once()


# --- a refused key goes to the back (QA M-1) ------------------------------------------------------


def test_refused_keys_do_not_starve_a_good_file_over_several_passes(factory) -> None:
    """Three keys the store always refuses and one good key: the failed rows go to the back of the
    claim order, so the next pass deletes the good file; the refused rows count their attempts."""
    refused = [f"attachments/p/refused-{i}.pdf" for i in range(3)]
    good = "attachments/p/good.pdf"
    _add_pending(factory, [*refused, good])
    store = FakeKeyStore([*refused, good], failing=refused)

    results = [od.drain_pending_deletions(store) for _ in range(3)]

    assert good not in store.objects
    assert sum(r.deleted for r in results) == 1
    assert sorted(_pending(factory)) == sorted(refused)
    with factory() as s:
        assert all(a >= 1 for a in s.scalars(select(PendingObjectDeletion.attempts)))


def test_a_failed_row_is_claimed_after_the_rows_that_have_not_failed(factory) -> None:
    """The row with attempts is inserted first (so it is first on disk and by ``created_at``): only
    the claim order puts the other one before it."""
    with factory() as s:
        s.execute(
            text(
                "INSERT INTO pending_object_deletion (id, storage_key, attempts, created_at) "
                "VALUES "
                "(gen_random_uuid(), 'attachments/p/a.pdf', 2, now() - interval '1 hour')"
            )
        )
        s.execute(
            text(
                "INSERT INTO pending_object_deletion (id, storage_key, attempts, created_at) "
                "VALUES "
                "(gen_random_uuid(), 'attachments/p/b.pdf', 0, now())"
            )
        )
        s.commit()
    store = FakeKeyStore(["attachments/p/a.pdf", "attachments/p/b.pdf"])

    od.drain_pending_deletions(store, should_stop=lambda: len(store.delete_calls) >= 1)

    assert store.delete_calls == ["attachments/p/b.pdf"]


# --- the request only wakes the loop; the client is bounded (QA M-2) ------------------------------


def test_the_erasure_request_runs_no_pass_and_only_wakes_the_loop(world: World) -> None:
    """The background task of the response is ``request_drain``: no store call, no database work
    for the files in the request's thread. Not called when the erasure rolled back."""
    with (
        patch.object(od, "drain_pending_deletions") as ran,
        patch("app.api.routers.lifecycle.request_drain") as woke,
    ):
        assert world.erase(world.patient).status_code == 200
        with patch(_DELAY, side_effect=RuntimeError("broker down")):
            assert world.erase(world.doctor).status_code == 503

    ran.assert_not_called()
    woke.assert_called_once_with()
    assert world.store.delete_calls == []


@pytest.mark.asyncio
async def test_request_drain_wakes_the_loop_from_another_thread() -> None:
    passes = 0

    def drain(store, should_stop) -> od.DrainResult:
        nonlocal passes
        passes += 1
        return od.DrainResult(0, 0)

    with patch.object(od, "drain_pending_deletions", drain):
        stop = asyncio.Event()
        task = asyncio.create_task(od.run_drain_loop(stop, interval=3600))
        await asyncio.sleep(0.2)
        assert passes == 1
        await asyncio.to_thread(od.request_drain)
        for _ in range(40):
            if passes == 2:
                break
            await asyncio.sleep(0.05)
        await od.stop_drain_loop(stop, task)

    assert passes == 2


def test_request_drain_without_a_loop_does_nothing() -> None:
    od.request_drain()  # no loop in this process: no error


@pytest.mark.asyncio
async def test_a_burst_of_requests_never_runs_two_passes_at_once() -> None:
    running = peak = passes = 0
    release = threading.Event()
    lock = threading.Lock()

    def drain(store, should_stop) -> od.DrainResult:
        nonlocal running, peak, passes
        with lock:
            running += 1
            peak = max(peak, running)
            passes += 1
        release.wait(10)
        with lock:
            running -= 1
        return od.DrainResult(0, 0)

    with patch.object(od, "drain_pending_deletions", drain):
        stop = asyncio.Event()
        task = asyncio.create_task(od.run_drain_loop(stop, interval=3600))
        await asyncio.sleep(0.2)  # the first pass is in flight
        for _ in range(5):
            await asyncio.to_thread(od.request_drain)
        await asyncio.sleep(0.2)
        release.set()
        await asyncio.sleep(0.3)
        await od.stop_drain_loop(stop, task)

    assert peak == 1
    assert passes == 2  # the five requests during a pass became one more pass


def test_the_deletion_client_has_short_timeouts_and_few_retries() -> None:
    """botocore's defaults are 60 s and up to five calls: a blackholed store would hold a pass
    for minutes. The client the drain builds is bounded."""
    config = od._default_store()._client.meta.config  # type: ignore[attr-defined]

    assert config.connect_timeout == 5 and config.read_timeout == 10
    assert config.retries["total_max_attempts"] == 2  # one retry after the first call


# --- the notification send holds no lock (QA M-3) -------------------------------------------------


@pytest.mark.parametrize("erased", ["patient", "doctor"])
def test_a_slow_send_does_not_hold_up_the_erasure_of_either_account(
    world: World, erased: str
) -> None:
    """The task commits its QUEUED row, releasing the account locks, before it sends. With the send
    blocked, the erasure of the patient or the doctor finishes; the task then ends without a row
    for the erasure to have left (the erasure deleted it) and without an error."""
    import app.workers.email_tasks as et  # noqa: PLC0415

    appt = world.patient_appointments[0]
    in_send, release = threading.Event(), threading.Event()
    outcome: dict[str, object] = {}

    def slow_send(notification) -> None:
        in_send.set()
        assert release.wait(30)

    def task() -> None:
        try:
            with patch.object(et, "_send_smtp", slow_send):
                et.send_appointment_notification.run(str(appt))  # type: ignore[attr-defined]
        except BaseException as exc:  # noqa: BLE001 - checked below
            outcome["error"] = exc

    thread = threading.Thread(target=task)
    thread.start()
    assert in_send.wait(30)
    erasing, box = _in_thread(lambda: world.erase(getattr(world, erased)))
    erasing.join(15)
    finished = not erasing.is_alive()
    release.set()
    thread.join(30)
    erasing.join(30)

    assert finished, "the erasure waited for the e-mail send"
    assert box["response"].status_code == 200, box
    assert "error" not in outcome, outcome
    assert _notifications_of(world.factory, appt) == 0


def test_the_notification_status_is_updated_after_the_send(world: World) -> None:
    appt = world.patient_appointments[0]
    before = _notifications_of(world.factory, appt)

    _run_notification(appt)

    with world.factory() as s:
        statuses = list(
            s.scalars(
                select(InAppNotification.status)
                .where(InAppNotification.appointment_id == appt)
                .order_by(InAppNotification.created_at)
            )
        )
    assert len(statuses) == before + 1 and statuses[-1] == "SENT"
