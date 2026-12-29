/** The part of the Hetzner Cloud API the Worker uses: a small catalogue, one firewall list and servers. */
import { json, readBody, type SimRequest, type SimResponse } from "./http.ts";

export type SimServer = {
  id: number;
  name: string;
  status: "running";
  labels: Record<string, string>;
  public_net: { ipv4: { ip: string } };
};

type CreateBody = { name: string; labels: Record<string, string>; user_data: string };

type Hooks = { onCreate: (userData: string) => void; onDelete: () => void };

/** Name, cores, memory in GB, disk in GB and the hourly price in euro. */
const TYPES: [name: string, cores: number, memory: number, disk: number, hourly: number][] = [
  ["cpx22", 2, 4, 80, 0.0128],
  ["cpx32", 4, 8, 160, 0.0224],
  ["cx33", 4, 8, 80, 0.0088],
  ["ccx13", 2, 8, 80, 0.0208],
  ["cpx42", 8, 16, 320, 0.0408],
];

const LOCATIONS = [
  { name: "nbg1", city: "Nuremberg", country: "DE" },
  { name: "fsn1", city: "Falkenstein", country: "DE" },
  { name: "hel1", city: "Helsinki", country: "FI" },
];

export class HetznerCloud {
  readonly servers = new Map<number, SimServer>();
  private readonly firewalls: { id: number; name: string }[] = [];
  private readonly hooks: Hooks;
  private lastId = 1000;

  constructor(hooks: Hooks) {
    this.hooks = hooks;
  }

  /** `path` is relative to the API's `/v1`. */
  handle(request: SimRequest): SimResponse {
    const { pathname, searchParams } = new URL(request.path, "http://hetzner.local");
    const route = `${request.method} ${pathname}`;

    if (route === "GET /server_types") return json(200, { server_types: serverTypes() });

    if (route === "GET /locations") return json(200, { locations: LOCATIONS });

    if (route === "GET /firewalls")
      return json(200, { firewalls: this.firewalls.filter(({ name }) => name === searchParams.get("name")) });

    if (route === "POST /firewalls") return this.createFirewall(request);

    if (route === "GET /servers") return json(200, { servers: this.labelled(searchParams.get("label_selector")) });

    if (route === "POST /servers") return this.createServer(request);

    const id = Number(/^\/servers\/(\d+)$/.exec(pathname)?.[1]);
    const server = this.servers.get(id);
    if (!server) return json(404, { error: { code: "not_found", message: "server not found" } });

    if (request.method === "DELETE") {
      this.servers.delete(id);
      this.hooks.onDelete();
    }

    return json(200, { server });
  }

  private createFirewall(request: SimRequest) {
    const firewall = { id: this.nextId(), name: readBody<{ name: string }>(request).name ?? "" };
    this.firewalls.push(firewall);
    return json(201, { firewall });
  }

  private createServer(request: SimRequest) {
    const { name = "", labels = {}, user_data: userData = "" } = readBody<CreateBody>(request);
    const id = this.nextId();

    // 192.0.2.0/24 is reserved for documentation, so the address can never be a real machine.
    const server: SimServer = {
      id,
      name,
      labels,
      status: "running",
      public_net: { ipv4: { ip: `192.0.2.${(id % 250) + 1}` } },
    };

    this.servers.set(id, server);
    this.hooks.onCreate(userData);
    return json(201, { server });
  }

  private labelled(selector: string | null) {
    const [name, value] = (selector ?? "").split("=");
    return [...this.servers.values()].filter((server) => !name || server.labels[name] === value);
  }

  private nextId() {
    this.lastId += 1;
    return this.lastId;
  }
}

const serverTypes = () =>
  TYPES.map(([name, cores, memory, disk, hourly]) => ({
    name,
    description: name.toUpperCase(),
    cores,
    memory,
    disk,
    architecture: "x86",
    prices: LOCATIONS.map((location) => ({ location: location.name, price_hourly: { gross: String(hourly) } })),
  }));
