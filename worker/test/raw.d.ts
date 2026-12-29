/** Vite's `?raw` import: a file's text, for tests that check another package's source. */
declare module "*?raw" {
  const text: string;
  export default text;
}
