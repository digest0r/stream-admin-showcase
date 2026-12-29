/**
 * Masked display form: the last 4 characters, e.g. `…a9f2`, the same on every network. They are shown only for keys of
 * 16+ characters (same rule as secrets), so short keys are never largely exposed.
 */
export function keyHint(key: string): string {
  return key.length >= 16 ? `…${key.slice(-4)}` : "…";
}
