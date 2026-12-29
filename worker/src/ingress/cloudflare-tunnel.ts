/**
 * Ingress: how the Worker reaches a restream server. The server joins a pre-created Cloudflare Tunnel, so it needs no
 * open port and keeps one fixed hostname (ADR-0003); the Worker calls the backend at that hostname (`media.url`).
 */
import { shellQuote } from "../provision/cloud-init";

/** Shell lines that install `cloudflared` and join the tunnel. Run last, once the backend is locked down. */
export function tunnelBootScript(tunnelToken: string): string {
  return `curl -fsSL -o /tmp/cloudflared.deb "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$(dpkg --print-architecture).deb"
dpkg -i /tmp/cloudflared.deb
cloudflared service install ${shellQuote(tunnelToken)}`;
}
