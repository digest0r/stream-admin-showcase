import { useId, useRef, useState } from "react";
import { api, type StreamKey } from "../api";
import { t } from "../i18n";
import { Dialog, useToast } from "../ui";
import { networkLabel } from "./shared";

const K = t.keys;

export function KeyReveal({ row, onClose }: { row: StreamKey; onClose: () => void }) {
  const warningId = useId();

  return (
    <Dialog title={K.revealTitle(networkLabel(row.network), row.keyHint)} onClose={onClose} describedBy={warningId}>
      <p className="key-reveal-warning" id={warningId}>
        {K.revealWarning}
      </p>
      <RevealControls row={row} close={onClose} />
    </Dialog>
  );
}

function RevealControls({ row, close }: { row: StreamKey; close: () => void }) {
  const flash = useToast();
  const closeButton = useRef<HTMLButtonElement>(null);
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function reveal() {
    setBusy(true);
    flash("");

    try {
      const result = await api.revealKey(row.id);
      closeButton.current?.focus();
      setKey(result.key);
    } catch (reason) {
      flash((reason as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="key-reveal" role="status">
        {key !== null && <code>{key}</code>}
      </div>
      <div className="dialog-actions">
        <button ref={closeButton} type="button" className="ghost" onClick={close}>
          {key === null ? t.common.cancel : K.hideKey}
        </button>
        {key === null && (
          <button type="button" className="primary" disabled={busy} onClick={() => void reveal()}>
            {busy ? K.revealing : K.revealAction}
          </button>
        )}
      </div>
    </>
  );
}
