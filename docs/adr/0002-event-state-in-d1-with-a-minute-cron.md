# 2. Event state lives in D1, driven by a minute cron

Status: accepted

Each stream event is one row in `stream_events`. A cron trigger fires every minute; the tick awaits the steps due
within its 55-second budget, so a step still runs on its exact second. A row lock (`lock_until`) keeps overlapping ticks
from doing the same work twice. Finished steps are recorded in `done_steps`, so every step is idempotent and a missed
minute is caught up.

**Why.** One store for everything the dashboard shows, and the precision the schedule needs fits inside a tick.

**Rejected.** A Durable Object per event. It would add alarms and a second place for state, without a need for
sub-second timing. Worth another look if many events ever run in parallel.
