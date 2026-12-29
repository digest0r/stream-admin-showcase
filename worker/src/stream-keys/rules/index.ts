/**
 * Shared, framework-free normalisation and validation for the stream form. Runs in the browser (instant feedback) and
 * again on the server (the only check that protects the data). Returns error codes; the UI translates them.
 * `worker/test/fixtures/stream-key-rules.json` describes the rules as data, so a form in another repository can run the
 * same cases.
 */
export * from "./account";
export * from "./date";
export * from "./event-url";
export * from "./key";
export * from "./limits";
export * from "./networks";
export * from "./submission";
