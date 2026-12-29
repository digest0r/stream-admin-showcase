import { useState } from "react";
import { api, type StreamKey } from "../api";
import { t } from "../i18n";
import { ActionMenu, type Actions, type MenuAction } from "../ui";
import { KeyDialog } from "./KeyDialog";
import { KeyReveal } from "./KeyReveal";
import { networkLabel } from "./shared";

const K = t.keys;

/** Admin actions shared by the Today and History tables. */
export function KeyActions({ row, busy, run, saved }: Actions & { row: StreamKey }) {
  const [dialog, setDialog] = useState<"edit" | "reveal" | null>(null);
  const close = () => setDialog(null);
  const active = row.status === "active";
  const editable = active || row.status === "disabled";
  const available = row.status !== "purged";
  const network = networkLabel(row.network);
  const actions: MenuAction[] = [];

  function toggle() {
    const status = active ? "disabled" : "active";
    void run(() => api.updateKey(row.id, { status }), active ? K.disabledFlash : K.enabledFlash);
  }

  function remove() {
    if (confirm(K.confirmDelete(network, row.keyHint))) void run(() => api.deleteKey(row.id), K.deletedFlash);
  }

  if (editable) actions.push({ label: K.editAction, onSelect: () => setDialog("edit") });
  if (available) actions.push({ label: K.revealAction, onSelect: () => setDialog("reveal") });
  if (editable) actions.push({ label: active ? K.disableAction : K.enableAction, onSelect: toggle });
  actions.push({ label: K.deleteAction, onSelect: remove, danger: true });

  return (
    <>
      <ActionMenu label={K.keyActions(network, row.account)} actions={actions} busy={busy} />
      {dialog === "edit" && editable && <KeyDialog row={row} onClose={close} onSaved={() => saved(K.updated)} />}
      {dialog === "reveal" && available && <KeyReveal row={row} onClose={close} />}
    </>
  );
}
