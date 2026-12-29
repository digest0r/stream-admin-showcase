/** The boot script that runs the media server's container, and the password rule it relies on. */
import { shellQuote } from "../../provision/cloud-init";

/** Characters that need no escaping inside single quotes, an env file or a header. */
const SAFE_PASSWORD = /^[A-Za-z0-9_.~+=-]+$/;

export const passwordOk = (password: string) =>
  password.length >= 12 && password.length <= 128 && SAFE_PASSWORD.test(password);

/** The container listens on localhost only: the outside world reaches it through the tunnel, never directly. */
export function bootScript({ password, image }: { password: string; image: string }): string {
  if (!passwordOk(password)) throw new Error("The media server password has characters that are not allowed");

  if (!/^[\w./:-]+$/.test(image)) throw new Error("Invalid media server image");

  return `apt-get update && apt-get install -y docker.io curl
install -m 600 /dev/null /etc/media-server.env
printf 'MEDIA_PASSWORD=%s\\n' ${shellQuote(password)} > /etc/media-server.env
docker run -d --name media-server --restart unless-stopped \\
  --env-file /etc/media-server.env -p 127.0.0.1:80:8080 ${shellQuote(image)}
for attempt in $(seq 1 90); do
  if curl -fsS -o /dev/null http://127.0.0.1:80/healthz; then break; fi
  sleep 5
done`;
}
