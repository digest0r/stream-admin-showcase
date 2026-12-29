# 3. The media server sits behind a Cloudflare Tunnel

Status: accepted

Every new server joins the same pre-created tunnel, so the Worker always calls one fixed hostname. The server's firewall
allows no inbound traffic.

**Why.** A new server for every event has a new address. Requesting a certificate for it each time would run into rate
limits and need open ports. The tunnel gives HTTPS, a stable URL and nothing to scan from outside.

**Cost.** One hostname means one reachable server at a time (see [ADR 4](0004-one-active-run-and-a-hard-stop.md)).
