"""Background download & install queue manager with bounded concurrency and cancellation."""

import threading
import time
from typing import Any, Callable, Dict, List, Optional, Tuple

from .utils import DownloadCancelled

ACTIVE_STATUSES = ("downloading", "installing")
PENDING_STATUSES = ("queued", *ACTIVE_STATUSES)
FINISHED_STATUSES = ("completed", "failed", "cancelled")


class DownloadJob:
    """State object for one queued mod download/install task."""

    def __init__(
        self,
        job_id: str,
        source: str,
        community: str,
        profile_name: str,
        title: str,
        subtitle: str = "",
        mod_id: Optional[int] = None,
        file_id: Optional[int] = None,
        total_bytes: int = 0,
    ) -> None:
        self.job_id = job_id
        self.source = source
        self.community = community
        self.profile_name = profile_name
        self.title = title
        self.subtitle = subtitle
        self.mod_id = mod_id
        self.file_id = file_id
        self.status = "queued"
        self.downloaded_bytes = 0
        self.total_bytes = max(0, int(total_bytes or 0))
        self.speed_bps = 0.0
        self.percent = 0
        self.message = "Queued"
        self.error = ""
        self.created_at = time.time()
        self.started_at: Optional[float] = None
        self.finished_at: Optional[float] = None
        self.cancel_event = threading.Event()
        self._last_sample_time = 0.0
        self._last_sample_bytes = 0

    def dedupe_key(self) -> Tuple[Any, ...]:
        return (self.source, self.community, self.profile_name, self.mod_id, self.file_id)

    def update_download_progress(self, done: int, total: int) -> None:
        now = time.monotonic()
        self.downloaded_bytes = max(0, int(done))
        if total and total > 0:
            self.total_bytes = int(total)
        if self.total_bytes > 0:
            self.percent = min(100, int(self.downloaded_bytes * 100 / self.total_bytes))

        if self._last_sample_time <= 0:
            self._last_sample_time = now
            self._last_sample_bytes = self.downloaded_bytes
        else:
            dt = now - self._last_sample_time
            if dt >= 0.4:
                inst_bps = max(0.0, (self.downloaded_bytes - self._last_sample_bytes) / dt)
                self.speed_bps = inst_bps if self.speed_bps <= 0 else (0.65 * self.speed_bps + 0.35 * inst_bps)
                self._last_sample_time = now
                self._last_sample_bytes = self.downloaded_bytes

        done_mb = self.downloaded_bytes / (1024 * 1024)
        if self.total_bytes > 0:
            tot_mb = self.total_bytes / (1024 * 1024)
            self.message = f"{done_mb:.1f} / {tot_mb:.1f} MB ({self.percent}%)"
        else:
            self.message = f"{done_mb:.1f} MB"

    def to_dict(self) -> Dict[str, Any]:
        return {
            "jobId": self.job_id,
            "source": self.source,
            "community": self.community,
            "profileName": self.profile_name,
            "title": self.title,
            "subtitle": self.subtitle,
            "modId": self.mod_id,
            "fileId": self.file_id,
            "status": self.status,
            "downloadedBytes": self.downloaded_bytes,
            "totalBytes": self.total_bytes,
            "speedBps": round(self.speed_bps, 1) if self.status == "downloading" else 0.0,
            "percent": self.percent,
            "message": self.message,
            "error": self.error,
            "createdAt": self.created_at,
            "startedAt": self.started_at,
            "finishedAt": self.finished_at,
        }


class DownloadQueueManager:
    """Thread-safe queue running up to max_workers downloads concurrently."""

    def __init__(self, max_workers: int = 2) -> None:
        self._lock = threading.Lock()
        self._seq = 0
        self._max_workers = max(1, min(2 if max_workers is None else int(max_workers), 3))
        self._jobs: Dict[str, DownloadJob] = {}
        self._order: List[str] = []
        self._runners: Dict[str, Callable[[DownloadJob], None]] = {}
        self._active_threads: int = 0
        self._stopped = False

    def set_max_workers(self, max_workers: int) -> int:
        with self._lock:
            self._max_workers = max(1, min(2 if max_workers is None else int(max_workers), 3))
            self._pump_locked()
            return self._max_workers

    def enqueue(
        self,
        source: str,
        community: str,
        profile_name: str,
        title: str,
        runner: Callable[[DownloadJob], None],
        subtitle: str = "",
        mod_id: Optional[int] = None,
        file_id: Optional[int] = None,
        total_bytes: int = 0,
    ) -> Tuple[Dict[str, Any], bool]:
        """Enqueue a job or return existing pending/active matching job. Returns (job_dict, already_queued)."""
        with self._lock:
            key = (source, community, profile_name, mod_id, file_id)
            for jid in self._order:
                existing = self._jobs[jid]
                if existing.status in PENDING_STATUSES and existing.dedupe_key() == key:
                    return existing.to_dict(), True

            self._seq += 1
            jid = f"dl-{self._seq}"
            job = DownloadJob(
                job_id=jid,
                source=source,
                community=community,
                profile_name=profile_name,
                title=title,
                subtitle=subtitle,
                mod_id=mod_id,
                file_id=file_id,
                total_bytes=total_bytes,
            )
            self._jobs[jid] = job
            self._order.append(jid)
            self._runners[jid] = runner
            self._pump_locked()
            return job.to_dict(), False

    def _pump_locked(self) -> None:
        if self._stopped:
            return
        while self._active_threads < self._max_workers:
            next_job: Optional[DownloadJob] = None
            for jid in self._order:
                cand = self._jobs[jid]
                if cand.status == "queued":
                    next_job = cand
                    break
            if next_job is None:
                break
            next_job.status = "downloading"
            next_job.started_at = time.time()
            next_job.message = "Starting..."
            self._active_threads += 1
            runner = self._runners[next_job.job_id]
            t = threading.Thread(target=self._run_job, args=(next_job, runner), daemon=True)
            t.start()

    def _run_job(self, job: DownloadJob, runner: Callable[[DownloadJob], None]) -> None:
        try:
            runner(job)
            with self._lock:
                if job.cancel_event.is_set():
                    job.status = "cancelled"
                    job.message = "Cancelled"
                else:
                    job.status = "completed"
                    job.percent = 100
                    job.speed_bps = 0.0
                    job.message = "Installed"
                job.finished_at = time.time()
        except DownloadCancelled:
            with self._lock:
                job.status = "cancelled"
                job.speed_bps = 0.0
                job.message = "Cancelled"
                job.finished_at = time.time()
        except Exception as exc:
            with self._lock:
                job.status = "failed"
                job.speed_bps = 0.0
                job.error = str(exc)
                job.message = f"Failed: {exc}"
                job.finished_at = time.time()
        finally:
            with self._lock:
                self._active_threads = max(0, self._active_threads - 1)
                self._pump_locked()

    def cancel(self, job_id: str) -> Dict[str, Any]:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                raise ValueError(f"Download job not found: {job_id}")
            if job.status in FINISHED_STATUSES:
                return job.to_dict()
            job.cancel_event.set()
            if job.status == "queued":
                job.status = "cancelled"
                job.message = "Cancelled"
                job.finished_at = time.time()
            else:
                job.message = "Cancelling..."
            return job.to_dict()

    def retry(self, job_id: str) -> Dict[str, Any]:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                raise ValueError(f"Download job not found: {job_id}")
            if job.status not in ("failed", "cancelled"):
                return job.to_dict()
            job.cancel_event = threading.Event()
            job.status = "queued"
            job.downloaded_bytes = 0
            job.speed_bps = 0.0
            job.percent = 0
            job.error = ""
            job.message = "Queued"
            job.started_at = None
            job.finished_at = None
            job._last_sample_time = 0.0
            job._last_sample_bytes = 0
            self._pump_locked()
            return job.to_dict()

    def clear_finished(self) -> int:
        with self._lock:
            to_rm = [jid for jid in self._order if self._jobs[jid].status in FINISHED_STATUSES]
            for jid in to_rm:
                self._order.remove(jid)
                self._jobs.pop(jid, None)
                self._runners.pop(jid, None)
            return len(to_rm)

    def snapshot(self) -> Dict[str, Any]:
        with self._lock:
            jobs = [self._jobs[jid].to_dict() for jid in self._order]
            active = sum(1 for j in jobs if j["status"] in ACTIVE_STATUSES)
            queued = sum(1 for j in jobs if j["status"] == "queued")
            total_speed = sum(j["speedBps"] for j in jobs if j["status"] == "downloading")
            return {
                "jobs": jobs,
                "activeCount": active,
                "queuedCount": queued,
                "totalSpeedBps": round(total_speed, 1),
                "maxConcurrency": self._max_workers,
            }

    def shutdown(self) -> None:
        with self._lock:
            self._stopped = True
            for job in self._jobs.values():
                if job.status in PENDING_STATUSES:
                    job.cancel_event.set()
