/** A part of an opened History day that folds: the header says what is inside, the body mounts (and loads) on open. */
import { ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";

export function Fold({
  title,
  aside,
  initiallyOpen = false,
  disabled = false,
  children,
}: {
  title: ReactNode;
  aside?: ReactNode;
  initiallyOpen?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const isOpen = open && !disabled;

  return (
    <section className={`fold${isOpen ? " open" : ""}`}>
      <button
        type="button"
        className="fold-head"
        aria-expanded={disabled ? undefined : isOpen}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight className="fold-chevron" size={16} aria-hidden="true" />
        <span className="fold-title">{title}</span>
        {aside && <span className="fold-aside">{aside}</span>}
      </button>
      {isOpen && <div className="fold-body">{children}</div>}
    </section>
  );
}
