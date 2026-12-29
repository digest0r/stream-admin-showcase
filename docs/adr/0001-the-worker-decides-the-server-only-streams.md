# 1. The Worker decides, the server only streams

Status: accepted

All control logic (schedule, steps, retries, detecting the end) runs in the Worker. The rented server runs only the
media server and `cloudflared`, and is deleted after the stream.

**Why.** The server is disposable and paid by the hour. State and decisions must survive it.

**The media server is a port.** The Worker talks to it through `worker/src/restream/backend.ts`; one adapter maps those
operations to the media server's HTTP API. The adapter owns its boot script, its readiness check, its password rule and
its definition of "really playing". Nothing outside `restream/` knows which product runs on the machine, so replacing
it means writing one adapter.

**Rejected.** An agent on the server that runs the day by itself: when it fails, nothing is left to notice.
