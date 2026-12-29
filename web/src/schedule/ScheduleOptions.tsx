import { type RefObject, useLayoutEffect, useRef } from "react";
import type { Video } from "../api";
import { t } from "../i18n";
import { formatDuration } from "../videos/video";
import { useBelow } from "./useBelow";

const S = t.schedule;

/** The picker's suggestion list, floating under the video cell like a spreadsheet's dropdown. */
export function ScheduleOptions({
  anchor,
  listId,
  options,
  highlight,
  onPick,
}: {
  anchor: RefObject<HTMLElement | null>;
  listId: string;
  options: Video[];
  highlight: number;
  onPick: (video: Video) => void;
}) {
  const style = useBelow(anchor, true);
  const selected = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (highlight >= 0) selected.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [highlight]);

  return (
    <div className="schedule-options" style={style} hidden={!style}>
      <div id={listId} role="listbox" aria-label={S.video}>
        {options.map((option, index) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard selection is handled by the combobox.
          <div
            key={option.id}
            ref={highlight === index ? selected : undefined}
            id={`${listId}-${index}`}
            role="option"
            tabIndex={-1}
            aria-selected={highlight === index}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => onPick(option)}
          >
            <span>{option.name}</span>
            <small className="mono">{formatDuration(option.durationSeconds)}</small>
          </div>
        ))}
      </div>
      {options.length === 0 && <p>{S.noMatches}</p>}
    </div>
  );
}
