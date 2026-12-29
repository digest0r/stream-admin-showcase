import type { StreamKey } from "../api";
import { t } from "../i18n";
import type { Actions } from "../ui";
import { KeyRow } from "./KeyRow";
import { useReceivedAt } from "./received-at";

const K = t.keys;

/** One day's keys in the order they arrived; `actions` is absent for schedulers, who only read them. */
export function KeyTable({ rows, timeZone, actions }: { rows: StreamKey[]; timeZone: string; actions?: Actions }) {
  const receivedAt = useReceivedAt(timeZone, true);
  if (rows.length === 0) return <p className="quiet-text">{K.emptyDay}</p>;

  return (
    <div className="table-scroll">
      <table className="data-table keys-table">
        <thead>
          <tr>
            <th title={timeZone}>{K.columns.receivedAt}</th>
            <th>{K.columns.network}</th>
            <th>{K.columns.key}</th>
            <th>{K.columns.account}</th>
            <th>{K.columns.status}</th>
            {actions && <th />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <KeyRow key={row.id} row={row} receivedAt={receivedAt(row.createdAt)} actions={actions} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
