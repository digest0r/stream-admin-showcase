import type { ReactNode } from "react";
import type { StreamKey } from "../api";
import { t } from "../i18n";
import type { Actions } from "../ui";
import { KeyActions } from "./KeyActions";
import { SourceMark } from "./SourceMark";
import { eventLink, networkLabel } from "./shared";

const K = t.keys;

export function KeyRow({ row, receivedAt, actions }: { row: StreamKey; receivedAt: ReactNode; actions?: Actions }) {
  const url = eventLink(row.eventUrl);

  return (
    <tr className={row.status === "disabled" ? "disabled" : undefined}>
      <td className="key-date-cell">{receivedAt}</td>
      <td>{networkLabel(row.network)}</td>
      <td>
        <code>{row.keyHint}</code> <SourceMark source={row.source} />
      </td>
      <td>
        {row.account}
        {url && (
          <>
            {" "}
            ·{" "}
            <a href={url} target="_blank" rel="noreferrer">
              {K.event}
            </a>
          </>
        )}
      </td>
      <td>
        <span className={`badge ${row.status}`}>{K.statuses[row.status]}</span>
      </td>
      {actions && (
        <td>
          <KeyActions row={row} {...actions} />
        </td>
      )}
    </tr>
  );
}
