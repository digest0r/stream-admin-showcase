# 7. Stream profiles and stream events

Status: accepted

A **profile** is the configuration of a recurring stream. An **event** is one occurrence of a profile on a date, keyed by
(profile, date). An event copies the plan when it is decided, so changing a setting does not move a stream that is
already planned.

**Why (profile, date) and not an event ID.** Stream keys arrive days ahead, before the event exists. With a natural key
they can be attached to it right away.

**Today** there is one profile, `default`. The schema and the settings already carry the profile; running several at once
also needs a hostname per server (see [ADR 3](0003-the-media-server-sits-behind-a-tunnel.md)).
