/** A quiet mark for where a key came from; the words are in its tooltip. */
import type { StreamKey } from "../api";
import { t } from "../i18n";

export function SourceMark({ source }: { source: StreamKey["source"] | undefined }) {
  if (!source) return null;

  const words = t.keys.sources[source];

  return (
    <span className={`source-mark source-${source}`} title={words} role="img" aria-label={words}>
      {source === "form" ? <FormIcon /> : <HandIcon />}
    </span>
  );
}

function FormIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="3" y="2" width="10" height="12" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5.5 6h5M5.5 8.5h5M5.5 11h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function HandIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M10.5 2.5l3 3-7.5 7.5H3v-3z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}
