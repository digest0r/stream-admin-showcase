import { Ellipsis } from "lucide-react";
import { useId, useRef } from "react";

export type MenuAction = { label: string; onSelect: () => void; danger?: boolean };

/** A native popover stays above scrolling tables and closes on selection, outside click or Escape. */
export function ActionMenu({ label, actions, busy }: { label: string; actions: MenuAction[]; busy: boolean }) {
  const id = useId();
  const list = useRef<HTMLUListElement>(null);

  return (
    <div className="menu">
      <button
        type="button"
        className="icon-action icon-button"
        aria-label={label}
        title={label}
        popoverTarget={id}
        disabled={busy}
      >
        <Ellipsis size={18} aria-hidden="true" />
      </button>
      <ul className="menu-list anchored-popover" id={id} ref={list} popover="auto">
        {actions.map((action) => (
          <li key={action.label}>
            <button
              type="button"
              className={action.danger ? "danger-text" : undefined}
              disabled={busy}
              onClick={() => {
                // The action may disable the button before its default popover action runs.
                list.current?.hidePopover();

                action.onSelect();
              }}
            >
              {action.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
