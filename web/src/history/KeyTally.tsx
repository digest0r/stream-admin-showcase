/** A day's keys at a glance: how many per network, as small network tiles with their counts. */
import type { Network } from "../api";
import { NetworkIcon } from "../keys/NetworkIcon";
import { NETWORKS } from "../keys/shared";

export type Tally = Map<Network, number>;

export const tallyTotal = (tally: Tally) => [...tally.values()].reduce((sum, count) => sum + count, 0);

export function KeyTally({ tally }: { tally: Tally }) {
  return (
    <span className="key-tally">
      {NETWORKS.flatMap(([network]) => {
        const count = tally.get(network);

        return count
          ? [
              <span key={network} className="key-tally-item">
                <NetworkIcon network={network} />
                <span className="mono">{count}</span>
              </span>,
            ]
          : [];
      })}
    </span>
  );
}

/** Adds up keys (one each) or per-network counts into a tally. */
export function tallyOf(items: { network: Network; count?: number }[]): Tally {
  const tally: Tally = new Map();
  for (const { network, count = 1 } of items) tally.set(network, (tally.get(network) ?? 0) + count);

  return tally;
}
