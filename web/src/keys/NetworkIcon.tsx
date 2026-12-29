/** A network as a small tile in its colour; the network's name is its label and tooltip. */
import type { Network } from "../api";
import { networkLabel } from "./shared";

const PATHS: Record<Network, string> = {
  alpha: "M10.6 5h2.8L18.5 19h-2.9l-1-3H9.4l-1 3H5.5zM10.2 13.6h3.6L12 8.2z",
  beta: "M7 5h5.8c2.7 0 4.3 1.3 4.3 3.5 0 1.400-.7 2.4-1.9 2.9 1.5.4 2.5 1.6 2.5 3.3 0 2.700-1.9 4.3-4.9 4.3H7zm2.8 5.5h2.5c1.300 0 2-.6 2-1.600s-.7-1.600-2-1.600H9.800zm0 6.200h2.800c1.400 0 2.200-.7 2.200-1.900s-.8-1.900-2.200-1.900H9.800z",
  custom: "M4 12l5-5 1.800 1.800L7.600 12l3.200 3.200L9 17zM20 12l-5 5-1.800-1.800 3.200-3.200-3.200-3.200L15 7z",
};

export function NetworkIcon({ network }: { network: Network }) {
  const label = networkLabel(network);

  return (
    <span className={`network-icon network-${network}`} role="img" aria-label={label} title={label}>
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
        <path d={PATHS[network]} fill="currentColor" />
      </svg>
    </span>
  );
}
