/** The networks a key can be for. Their RTMP servers are rows of the `networks` table. */
export type Network = (typeof NETWORKS)[number];

/** Two example networks with their own key formats, and any other RTMP server given as a full URL. */
export const NETWORKS = ["alpha", "beta", "custom"] as const;

export function isNetwork(value: unknown): value is Network {
  return typeof value === "string" && (NETWORKS as readonly string[]).includes(value);
}
