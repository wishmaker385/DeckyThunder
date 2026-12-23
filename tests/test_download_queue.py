"""Unit tests for py_modules.download_queue."""

import os
import sys
import threading
import time
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from py_modules.download_queue import DownloadQueueManager
from py_modules.utils import DownloadCancelled


def _wait_until(pred, timeout: float = 3.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if pred():
            return True
        time.sleep(0.02)
    return False


class TestDownloadQueue(unittest.TestCase):
    def test_concurrency_limit_and_completion(self):
        q = DownloadQueueManager(max_workers=2)
        lock = threading.Lock()
        running = 0
        max_seen = 0
        gate = threading.Event()

        def runner(job):
            nonlocal running, max_seen
            with lock:
                running += 1
                max_seen = max(max_seen, running)
            job.update_download_progress(50, 100)
            gate.wait(timeout=2.0)
            job.update_download_progress(100, 100)
            with lock:
                running -= 1

        for i in range(4):
            q.enqueue("gamebanana", "g", "Default", f"Mod {i}", runner, mod_id=i, file_id=i)

        self.assertTrue(_wait_until(lambda: q.snapshot()["activeCount"] == 2))
        self.assertEqual(q.snapshot()["queuedCount"], 2)
        gate.set()
        self.assertTrue(_wait_until(lambda: all(j["status"] == "completed" for j in q.snapshot()["jobs"])))
        self.assertEqual(max_seen, 2)
        self.assertEqual(q.clear_finished(), 4)
        self.assertEqual(q.snapshot()["jobs"], [])

    def test_deduplication(self):
        q = DownloadQueueManager(max_workers=1)
        gate = threading.Event()

        def runner(job):
            gate.wait(timeout=2.0)

        j1, dup1 = q.enqueue("gamebanana", "g", "Default", "Mod A", runner, mod_id=10, file_id=20)
        j2, dup2 = q.enqueue("gamebanana", "g", "Default", "Mod A", runner, mod_id=10, file_id=20)
        self.assertFalse(dup1)
        self.assertTrue(dup2)
        self.assertEqual(j1["jobId"], j2["jobId"])
        gate.set()
        self.assertTrue(_wait_until(lambda: q.snapshot()["activeCount"] == 0))

    def test_cancel_queued_and_active(self):
        q = DownloadQueueManager(max_workers=1)
        started = threading.Event()

        def active_runner(job):
            started.set()
            while not job.cancel_event.is_set():
                time.sleep(0.01)
            raise DownloadCancelled("cancelled")

        j_active, _ = q.enqueue("gamebanana", "g", "Default", "Active", active_runner, mod_id=1, file_id=1)
        j_queued, _ = q.enqueue("gamebanana", "g", "Default", "Queued", lambda j: None, mod_id=2, file_id=2)

        self.assertTrue(started.wait(timeout=1.0))
        q.cancel(j_queued["jobId"])
        q.cancel(j_active["jobId"])

        self.assertTrue(_wait_until(lambda: q.snapshot()["activeCount"] == 0 and q.snapshot()["queuedCount"] == 0))
        statuses = {j["jobId"]: j["status"] for j in q.snapshot()["jobs"]}
        self.assertEqual(statuses[j_active["jobId"]], "cancelled")
        self.assertEqual(statuses[j_queued["jobId"]], "cancelled")

    def test_failure_and_retry(self):
        q = DownloadQueueManager(max_workers=1)
        attempts = {"n": 0}

        def flaky(job):
            attempts["n"] += 1
            if attempts["n"] == 1:
                raise RuntimeError("network hiccup")

        j, _ = q.enqueue("gamebanana", "g", "Default", "Flaky", flaky, mod_id=7, file_id=8)
        self.assertTrue(_wait_until(lambda: q.snapshot()["jobs"][0]["status"] == "failed"))
        self.assertIn("network hiccup", q.snapshot()["jobs"][0]["error"])

        q.retry(j["jobId"])
        self.assertTrue(_wait_until(lambda: q.snapshot()["jobs"][0]["status"] == "completed"))
        self.assertEqual(attempts["n"], 2)

    def test_max_workers_clamped(self):
        q = DownloadQueueManager(max_workers=99)
        self.assertEqual(q.snapshot()["maxConcurrency"], 3)
        self.assertEqual(q.set_max_workers(0), 1)
        self.assertEqual(q.set_max_workers(5), 3)


if __name__ == "__main__":
    unittest.main()
