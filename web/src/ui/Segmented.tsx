/** A segmented control: a few exclusive choices side by side, one selected. A radio group underneath. */
import { useId } from "react";

export type SegmentedOption<T extends string> = { value: T; label: string };

export function Segmented<T extends string>(props: {
  label: string;
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  const name = useId();

  return (
    <div className="segmented" role="radiogroup" aria-label={props.label}>
      {props.options.map((option) => (
        <label key={option.value}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === props.value}
            onChange={() => props.onChange(option.value)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  );
}
