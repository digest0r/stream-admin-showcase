# Domain glossary

The words used in the code, the dashboard and the docs.

| Term                     | Meaning                                                                                                                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Stream profile**       | The configuration of a recurring stream: times, time zone, steps, playlist source, server. There is one, `default`.                                              |
| **Stream event**         | One occurrence of a profile on a date, and what the automation decided and did for it. Statuses: `NO_STREAM`, `PLANNED`, `RUNNING`, `DONE`, `FAILED`, `SKIPPED`. |
| **Decision time**        | When the automation reads the playlist source and decides whether there is a stream that day.                                                                    |
| **Start time**           | When the video goes live. The configured time, or one written next to the date in the playlist sheet.                                                            |
| **Rundown**              | When each step around the start runs, as offsets in seconds from the start time.                                                                                 |
| **Playlist source**      | Where the automation reads what to stream: the schedule in the app, or a Google Sheet.                                                                           |
| **Schedule**             | The in-app calendar, with at most one video per date.                                                                                                            |
| **Video library**        | The videos that can be scheduled. A video can stream once it has a duration, a file and a failover loop.                                                         |
| **Run**                  | One rented server's life: `PROVISIONING → READY → TEARDOWN → DONE`, or `FAILED`. At most one is active.                                                          |
| **Hard stop**            | The latest time a run's server may exist. The sweep deletes any server past it ([ADR 4](docs/adr/0004-one-active-run-and-a-hard-stop.md)).                       |
| **Restream**             | The object on the media server that holds the input, the failover loop, the playlist and the outputs.                                                            |
| **Restream backend**     | The port in front of the media server, `worker/src/restream/backend.ts`.                                                                                         |
| **Output**               | One destination of the restream: an RTMP address plus a stream key. Created disabled, enabled just before the start.                                             |
| **Failover loop**        | A short looping video that plays when the main input drops.                                                                                                      |
| **Stream key**           | A destination's secret for one date. Encrypted, shown as a hint, purged after the stream. Statuses: `active`, `disabled`, `used`, `purged`.                      |
| **Network**              | Where a key belongs: `alpha` and `beta` are two made-up platforms with their own key formats, `custom` is any full RTMP address.                                 |
| **Intake**               | The signed public endpoint `POST /v1/stream-keys`, where another app submits stream keys.                                                                        |
| **Auto mode**            | On: the cron drives stream events. Off: only the hard-stop sweep runs.                                                                                           |
| **Alert**                | A message to Telegram or Slack when something needs a person. Sent once per incident, and retracted where the channel allows it.                                 |
| **Notice**               | What the Worker tells a person, stored as a code with parameters and an English text. The dashboard renders the code in its own language.                        |
| **Admin**, **Scheduler** | The two roles ([ADR 6](docs/adr/0006-accounts-behind-cloudflare-access.md)).                                                                                     |
