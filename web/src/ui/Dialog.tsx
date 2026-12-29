import { type ReactNode, useId, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ToastProvider } from "./flash";

export type DialogProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
  describedBy?: string;
};

/** Keep native focus handling and notifications inside the modal, even when opened from a scrolling table. */
export function Dialog({ title, children, onClose, busy, describedBy }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return createPortal(
    <dialog
      className="dialog"
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <h2 className="label" id={titleId}>
        {title}
      </h2>
      <ToastProvider>{children}</ToastProvider>
    </dialog>,
    document.body,
  );
}
