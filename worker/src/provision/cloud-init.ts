export type BootstrapInput = {
  /** The restream backend's own install script (`RestreamBackend.bootScript`). */
  backendScript: string;
  /** How the Worker will reach the server (`tunnelBootScript`). */
  ingressScript: string;
};

/** POSIX single-quote escaping, so secrets and versions can never break out of the shell script. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * Hetzner user-data for a restream VM. Order matters:
 * 1. install the restream backend and set its admin password before anything can reach it;
 * 2. only then open the ingress (the Cloudflare Tunnel). The Hetzner Cloud Firewall already blocks all inbound traffic.
 * The password and token are visible to root on this VM only (user-data is readable from the metadata service).
 */
export function buildUserData(input: BootstrapInput): string {
  return `#!/usr/bin/env bash
set -euo pipefail
exec > >(tee -a /var/log/stream-bootstrap.log) 2>&1
export DEBIAN_FRONTEND=noninteractive

${input.backendScript}

${input.ingressScript}
echo "stream-admin bootstrap finished"
`;
}
