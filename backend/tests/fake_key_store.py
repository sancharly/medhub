"""A fake object store for the deletion of an erased patient's files (TASK-253).

Mirrors the part of ``ObjectStorageClient`` the drain uses, ``delete_object_or_raise``: deleting a
missing key succeeds (S3 semantics), and a store that is down raises an error whose text carries
the key, as botocore's ``EndpointConnectionError`` carries the URL. It records every call.
"""

from __future__ import annotations

import threading
import time
from collections.abc import Iterable


class FakeKeyStore:
    def __init__(
        self,
        keys: Iterable[str] = (),
        *,
        down: bool = False,
        failing: Iterable[str] = (),
        delay: float = 0.0,
    ) -> None:
        self.objects: set[str] = set(keys)
        self.down = down
        self.failing = set(failing)
        self.delay = delay
        self.delete_calls: list[str] = []
        self._lock = threading.Lock()

    def delete_object_or_raise(self, key: str) -> None:
        with self._lock:
            self.delete_calls.append(key)
        if self.delay:
            time.sleep(self.delay)
        if self.down or key in self.failing:
            raise ConnectionError(f"Could not connect to the endpoint URL: http://store/b/{key}")
        with self._lock:
            self.objects.discard(key)


def wait_until(condition, timeout: float = 30.0) -> bool:
    """Poll ``condition`` until it is true or ``timeout`` seconds pass."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        if condition():
            return True
        time.sleep(0.05)
    return bool(condition())


class DrainLoopThread:
    """The lifespan's deletion loop, running in its own thread and event loop (as in the app).

    The TestClient does not run the lifespan, so a test that needs the files deleted after an
    erasure response starts this; ``request_drain`` from the request then wakes it.
    """

    def __init__(self, interval: float = 3600.0) -> None:
        self._interval = interval
        self._ready = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._loop = None
        self._stop = None
        self._task = None

    def _run(self) -> None:
        import asyncio  # noqa: PLC0415

        from app.identity import object_deletion as od  # noqa: PLC0415

        async def main() -> None:
            self._loop = asyncio.get_running_loop()
            self._stop = asyncio.Event()
            self._task = asyncio.create_task(od.run_drain_loop(self._stop, self._interval))
            await asyncio.sleep(0)  # let the task register its wake-up
            self._ready.set()
            await self._task

        asyncio.run(main())

    def __enter__(self) -> DrainLoopThread:
        self._thread.start()
        assert self._ready.wait(10), "the deletion loop did not start"
        return self

    def __exit__(self, *exc: object) -> None:
        import asyncio  # noqa: PLC0415

        from app.identity import object_deletion as od  # noqa: PLC0415

        asyncio.run_coroutine_threadsafe(
            od.stop_drain_loop(self._stop, self._task), self._loop
        ).result(30)
        self._thread.join(30)
