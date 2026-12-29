/**
 * A D1 binding that counts the rows D1 bills (`meta.rows_read` / `rows_written`), for usage budget tests. `first()`
 * goes through `all()`, since only `all()` and `run()` report meta; `raw()` is not used by the Worker.
 */
export type Meter = { db: D1Database; read: number; written: number; queries: number; reset(): void };

export function meterD1(inner: D1Database): Meter {
  const meter: Meter = {
    db: undefined as unknown as D1Database,
    read: 0,
    written: 0,
    queries: 0,
    reset() {
      meter.read = 0;
      meter.written = 0;
      meter.queries = 0;
    },
  };

  const count = (meta: D1Meta) => {
    meter.read += meta.rows_read;
    meter.written += meta.rows_written;
    meter.queries += 1;
  };

  const wrap = (statement: D1PreparedStatement): D1PreparedStatement =>
    ({
      inner: statement,
      bind: (...values: unknown[]) => wrap(statement.bind(...values)),
      async all() {
        const result = await statement.all();
        count(result.meta);
        return result;
      },
      async run() {
        const result = await statement.run();
        count(result.meta);
        return result;
      },
      async first(column?: string) {
        const result = await statement.all<Record<string, unknown>>();
        count(result.meta);
        const row = result.results[0];
        if (!row) return null;

        return column === undefined ? row : row[column];
      },
      raw: () => {
        throw new Error("raw() is not metered");
      },
    }) as unknown as D1PreparedStatement;

  meter.db = {
    prepare: (sql: string) => wrap(inner.prepare(sql)),
    async batch(statements: D1PreparedStatement[]) {
      const results = await inner.batch(
        statements.map((statement) => (statement as unknown as { inner: D1PreparedStatement }).inner),
      );

      for (const result of results) count(result.meta);
      return results;
    },
    exec: (sql: string) => inner.exec(sql),
  } as unknown as D1Database;

  return meter;
}
