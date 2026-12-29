import { Check, X } from "lucide-react";
import { useState } from "react";
import { t } from "../i18n";
import { Dialog, type DialogProps } from "./Dialog";
import { useToast } from "./flash";
import { errorText } from "./format";

type Props = Pick<DialogProps, "title" | "children" | "onClose"> & {
  submitLabel?: string;
  onSubmit: (form: FormData) => Promise<void>;
};

/** The owner closes on success. A rejected save keeps the draft open and reports the error in the dialog. */
export function FormDialog({ title, ...props }: Props) {
  const [busy, setBusy] = useState(false);

  return (
    <Dialog title={title} busy={busy} onClose={props.onClose}>
      <Editor {...props} busy={busy} setBusy={setBusy} />
    </Dialog>
  );
}

function Editor({
  children,
  onSubmit,
  onClose,
  submitLabel,
  busy,
  setBusy,
}: Omit<Props, "title"> & {
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const flash = useToast();

  async function save(form: HTMLFormElement) {
    if (busy) return;

    const data = new FormData(form);
    setBusy(true);
    flash("");

    try {
      await onSubmit(data);
    } catch (reason) {
      flash(errorText(reason), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        void save(event.currentTarget);
      }}
    >
      <fieldset disabled={busy}>
        {children}
        <div className="dialog-actions">
          <button type="submit" className="primary">
            <Check size={16} aria-hidden="true" />
            {busy ? t.common.working : (submitLabel ?? t.common.save)}
          </button>
          <button type="button" className="ghost" onClick={onClose}>
            <X size={16} aria-hidden="true" />
            {t.common.cancel}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
