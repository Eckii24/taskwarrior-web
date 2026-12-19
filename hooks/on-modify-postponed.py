#!/usr/bin/env python3
"""
Taskwarrior on-modify hook: count how often a task was postponed.

Increments the numeric UDA `postponed` when a modification moves the plan
date to a later calendar day (local time):

- `scheduled` is the plan date; tasks that have no scheduled date before
  and after the change use `due` instead.
- Only a date that was already set counts: planning a task for the first
  time, pulling it earlier, clearing it or parking it with `wait:someday`
  are decisions, not postponements.
- One modification counts at most once, even if it moves several dates.
- Recurring templates are skipped; their dates only shape future instances.

The counter is never reset. Hooks do not run on sync, so a postponement is
counted once, by the client that made it.

Needs in the taskrc:
    uda.postponed.type=numeric
    uda.postponed.label=Postponed
"""
import json
import sys
from datetime import datetime, timezone

FIELD = "postponed"


def local_day(value):
    """Local calendar day of a Taskwarrior date (20261224T230000Z), or None."""
    if not value:
        return None
    try:
        moment = datetime.strptime(value, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
    except ValueError:
        return None
    return moment.astimezone().date()


def plan_field(old, new):
    if old.get("scheduled") or new.get("scheduled"):
        return "scheduled"
    return "due"


def is_postponed(old, new):
    if new.get("status") == "recurring":
        return False
    field = plan_field(old, new)
    before = local_day(old.get(field))
    after = local_day(new.get(field))
    return before is not None and after is not None and after > before


def main():
    old = json.loads(sys.stdin.readline())
    new = json.loads(sys.stdin.readline())
    if is_postponed(old, new):
        try:
            count = int(float(new.get(FIELD) or 0))
        except (TypeError, ValueError):
            count = 0
        new[FIELD] = count + 1
    print(json.dumps(new, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
