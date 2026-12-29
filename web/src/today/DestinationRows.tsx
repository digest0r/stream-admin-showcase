/** One row per key of the day, and one per server output that no key matches, with what can be done to each. */
import { ExternalLink, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { api, type Network } from "../api";
import { t } from "../i18n";
import { KeyActions } from "../keys/KeyActions";
import { NetworkIcon } from "../keys/NetworkIcon";
import { SourceMark } from "../keys/SourceMark";
import { eventLink, NETWORKS } from "../keys/shared";
import type { Actions } from "../ui";
import type { DestinationRow, StrayOutput } from "./key-sync";
import type { Run } from "./view";

const D = t.today.destinations;

const rowClass: Partial<Record<DestinationRow["sync"], string>> = { missing: "is-missing", purged: "is-purged" };

export function KeyDestination({
  row,
  actions,
  receivedAt,
}: {
  row: DestinationRow;
  actions: Actions;
  receivedAt: ReactNode;
}) {
  const { key, sync, live } = row;
  const eventUrl = eventLink(key.eventUrl);

  const account = (
    <>
      <NetworkIcon network={key.network} />
      <span className="destination-account" title={key.account}>
        {key.account}
      </span>
    </>
  );

  return (
    <tr className={rowClass[sync]}>
      <td>
        {eventUrl ? (
          <a className="destination" href={eventUrl} target="_blank" rel="noopener noreferrer">
            {account}
            <ExternalLink size={14} aria-hidden="true" />
          </a>
        ) : (
          <span className="destination">{account}</span>
        )}
      </td>
      <td className="mono">
        {key.keyHint} <SourceMark source={key.source} />
      </td>
      <td className="destination-received">{receivedAt}</td>
      <td>
        <span className={`sync sync-${sync}`}>{D[`sync_${sync}`]}</span>
      </td>
      <td>{sync === "onServer" ? <OutputState live={live} /> : "—"}</td>
      <td className="row-action">
        <KeyActions row={key} {...actions} />
      </td>
    </tr>
  );
}

export function StrayDestination({
  output,
  runId,
  busy,
  run,
}: {
  output: StrayOutput;
  runId: string | null;
  busy: boolean;
  run: Run;
}) {
  const { network, account } = fromLabel(output.label);

  return (
    <tr className="is-stray">
      <td>
        <span className="destination">
          {network && <NetworkIcon network={network} />}
          <span className="destination-account" title={account}>
            {account}
          </span>
        </span>
      </td>
      <td className="mono">—</td>
      <td>—</td>
      <td>
        <span className="sync sync-stray">{D.onlyOnServer}</span>
      </td>
      <td>
        <OutputState live={output.enabled} />
      </td>
      <td className="row-action">
        {runId && (
          <button
            type="button"
            className="icon-action danger-text"
            title={D.remove}
            aria-label={`${D.remove}: ${output.label}`}
            disabled={busy}
            onClick={() => {
              if (confirm(D.confirmRemove(output.label)))
                void run(() => api.removeOutput(runId, output.id), D.removed(output.label));
            }}
          >
            <Trash2 size={17} aria-hidden="true" />
          </button>
        )}
      </td>
    </tr>
  );
}

function OutputState({ live }: { live: boolean }) {
  return (
    <span className="output-state">
      <span className={`dot ${live ? "dot-live" : ""}`} aria-hidden="true" />
      {live ? D.live : D.off}
    </span>
  );
}

/** The Worker labels outputs "<network> <account>"; an output added elsewhere may have any label. */
function fromLabel(label: string): { network: Network | null; account: string } {
  const [first, ...rest] = label.split(" ");
  const network = NETWORKS.find(([id]) => id === first)?.[0] ?? null;

  return network ? { network, account: rest.join(" ") || label } : { network: null, account: label };
}
