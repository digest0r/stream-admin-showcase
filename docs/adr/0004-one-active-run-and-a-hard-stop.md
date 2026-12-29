# 4. One active run at a time, and a hard stop that trusts the provider

Status: accepted

A unique partial index on `runs` allows one run that is not `DONE` or `FAILED`. Every server is created with the labels
`role=restream` and `expires=<epoch>`. The cron asks Hetzner for servers with that role and deletes any that are past
`expires`, whatever the database says.

**Why.** A forgotten server is the most expensive failure. Because the sweep reads the provider's own list, neither a
bug in the state machine nor a lost row can keep a server running past its hard stop.

**Frequency.** Every minute while a run is active or ended within the last hour, otherwise every tenth minute.
