"""What each agent is doing right now.

Real work is wrapped in `track(...)`, which keeps an AgentRun row "running"
while it happens and closes it with a result. The live view reads the running
rows. Tracking never breaks the real work: every DB write here is guarded.

    with agent_runs.track(ws, "scout", "Finding prospects", detail='for "UK"', total=10) as run:
        for person in people:
            run.step(f"Checking {name}", done=n)
        run.finish("Found 4 prospects")
"""

from __future__ import annotations

import logging
import time
from contextlib import contextmanager
from datetime import timedelta

from django.utils import timezone

logger = logging.getLogger(__name__)

STALE_AFTER = timedelta(minutes=10)
KEEP_FOR = timedelta(days=3)
STEP_WRITE_EVERY = 1.0  # seconds between progress writes

# The dev scheduler sets this so the heartbeat records its real interval
# instead of the beat schedule's.
SCHEDULER_INTERVAL_OVERRIDE: int | None = None


class RunHandle:
    def __init__(self, run):
        self.run = run
        self._last_write = 0.0
        self._result = ""

    def step(self, detail: str | None = None, done: int | None = None) -> None:
        if self.run is None:
            return
        if detail is not None:
            self.run.detail = detail[:300]
        if done is not None:
            self.run.progress_done = max(0, int(done))
        now = time.monotonic()
        if now - self._last_write < STEP_WRITE_EVERY:
            return
        self._last_write = now
        _save(self.run, ["detail", "progress_done"])

    def finish(self, result: str) -> None:
        self._result = (result or "")[:300]


def _save(run, fields) -> None:
    try:
        run.save(update_fields=fields)
    except Exception:
        logger.exception("Could not update agent run %s", getattr(run, "pk", None))


def start(workspace_id, agent: str, label: str, *, detail: str = "", total: int | None = None, campaign=None):
    """Open a running AgentRun. Returns None if it can't be written."""
    from apps.outbound.models import AgentRun

    try:
        return AgentRun.objects.create(
            workspace_id=workspace_id,
            agent=agent,
            label=label[:120],
            detail=(detail or "")[:300],
            progress_total=total,
            campaign_id=getattr(campaign, "pk", campaign),
        )
    except Exception:
        logger.exception("Could not start agent run %s/%s", agent, label)
        return None


def close(run, *, status: str = "done", result: str = "", done: int | None = None) -> None:
    if run is None:
        return
    run.status = status
    run.result = (result or "")[:300]
    run.finished_at = timezone.now()
    if done is not None:
        run.progress_done = done
    elif status == "done" and run.progress_total:
        run.progress_done = run.progress_total
    _save(run, ["status", "result", "finished_at", "progress_done", "detail"])


@contextmanager
def track(workspace_id, agent: str, label: str, *, detail: str = "", total: int | None = None, campaign=None):
    run = start(workspace_id, agent, label, detail=detail, total=total, campaign=campaign)
    handle = RunHandle(run)
    try:
        yield handle
    except BaseException as exc:
        close(run, status="failed", result=(handle._result or str(exc) or exc.__class__.__name__))
        raise
    else:
        close(run, status="done", result=handle._result)


# -------------------------------------------------------------- heartbeat


def beat_interval() -> int:
    from django.conf import settings

    entry = (getattr(settings, "CELERY_BEAT_SCHEDULE", None) or {}).get("outbound-autopilot-tick") or {}
    schedule = entry.get("schedule")
    try:
        return int(getattr(schedule, "total_seconds", lambda: schedule)())
    except (TypeError, ValueError):
        return 300


def record_tick(interval: int | None = None) -> None:
    """The scheduler just woke the agents."""
    from apps.outbound.models import AgentRun, AgentSchedulerTick

    try:
        seconds = int(interval or SCHEDULER_INTERVAL_OVERRIDE or beat_interval())
        AgentSchedulerTick.objects.update_or_create(
            key="outbound", defaults={"last_tick_at": timezone.now(), "interval_seconds": max(1, seconds)}
        )
        AgentRun.objects.filter(finished_at__lt=timezone.now() - KEEP_FOR).delete()
    except Exception:
        logger.exception("Could not record scheduler tick")


def scheduler_state() -> dict:
    from apps.outbound.models import AgentSchedulerTick

    tick = AgentSchedulerTick.objects.filter(key="outbound").first()
    if not tick or not tick.last_tick_at:
        return {"interval_seconds": beat_interval(), "last_tick_at": None, "next_tick_at": None}
    interval = tick.interval_seconds or beat_interval()
    nxt = tick.last_tick_at + timedelta(seconds=interval)
    now = timezone.now()
    if nxt < now:
        # Missed ticks: the next one is due as soon as the scheduler wakes.
        missed = int((now - nxt).total_seconds() // interval) + 1
        nxt = nxt + timedelta(seconds=interval * missed) if missed < 1000 else now
    return {"interval_seconds": interval, "last_tick_at": tick.last_tick_at, "next_tick_at": nxt}


def expire_stale(workspace_id=None) -> int:
    """Runs left "running" by a crashed worker are closed as failed."""
    from apps.outbound.models import AgentRun

    qs = AgentRun.objects.filter(status=AgentRun.Status.RUNNING, started_at__lt=timezone.now() - STALE_AFTER)
    if workspace_id:
        qs = qs.filter(workspace_id=workspace_id)
    try:
        return qs.update(status=AgentRun.Status.FAILED, finished_at=timezone.now(), result="Stopped unexpectedly")
    except Exception:
        logger.exception("Could not expire stale agent runs")
        return 0
