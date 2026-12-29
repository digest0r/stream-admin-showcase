import { Loader, X } from "lucide-react";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useId, useState } from "react";
import { t } from "../i18n";
import { errorText } from "./format";

export type Actions = ReturnType<typeof useAction>;

type Notice = { id: string; text: string; tone: "ok" | "error" | "busy"; detail?: string };
type Show = (text: string, tone?: Notice["tone"], detail?: string) => void;

const ToastContext = createContext<((id: string, notice?: Notice) => void) | null>(null);

/** One stack per interactive surface. Native modal dialogs need their own stack above the backdrop. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Notice[]>([]);

  const update = useCallback((id: string, notice?: Notice) => {
    setItems((current) => {
      if (!notice && !current.some((item) => item.id === id)) return current;

      const others = current.filter((item) => item.id !== id);
      return notice ? [...others, notice] : others;
    });
  }, []);

  return (
    <ToastContext.Provider value={update}>
      {children}
      {items.length > 0 && (
        <div className="toast">
          {items.map((item) => (
            <Toast key={item.id} item={item} dismiss={update} />
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
}

/** Each caller can replace its own progress message without clearing unrelated toasts. */
export function useToast(): Show {
  const update = useContext(ToastContext);
  const id = useId();
  if (!update) throw new Error("Missing ToastProvider");

  useEffect(() => () => update(id), [id, update]);

  return useCallback(
    (text, tone = "ok", detail) => {
      update(id, text ? { id, text, tone, detail } : undefined);
    },
    [id, update],
  );
}

export function useToastMessage(text?: string | null, tone: Notice["tone"] = "error") {
  const show = useToast();
  useEffect(() => show(text ?? "", tone), [text, tone, show]);
}

/** Wraps an action with a busy state and reports the outcome. */
export function useAction(after?: () => Promise<unknown>) {
  const flash = useToast();
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      await after?.();
    } catch (reason) {
      flash(errorText(reason), "error");
    } finally {
      setBusy(false);
    }
  }, [after, flash]);

  const saved = useCallback(
    (done: string) => {
      setBusy(true);
      flash(done);
      void refresh();
    },
    [flash, refresh],
  );

  const run = useCallback(
    async (work: () => Promise<unknown>, done: string) => {
      setBusy(true);

      try {
        await work();
        flash(done);
      } catch (reason) {
        flash(errorText(reason), "error");
      } finally {
        await refresh();
      }
    },
    [flash, refresh],
  );

  return { busy, run, saved };
}

function Toast({ item, dismiss }: { item: Notice; dismiss: (id: string) => void }) {
  useEffect(() => {
    if (item.tone === "busy") return;

    const timer = setTimeout(() => dismiss(item.id), 10_000);
    return () => clearTimeout(timer);
  }, [item, dismiss]);

  return (
    <p className={`flash flash-${item.tone}`} role={item.tone === "error" ? "alert" : "status"}>
      {item.tone === "busy" && <Loader size={16} className="spin" aria-hidden="true" />}
      <span>
        {item.text}
        {item.detail && <strong className="flash-detail">{item.detail}</strong>}
      </span>
      <button
        type="button"
        className="icon-action flash-close"
        title={t.common.dismiss}
        aria-label={t.common.dismiss}
        onClick={() => dismiss(item.id)}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </p>
  );
}
