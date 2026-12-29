import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { StreamKey } from "../api";
import { t } from "../i18n";
import { Destinations } from "../today/Destinations";
import { destinations } from "../today/key-sync";
import { KeyTable } from "./KeyTable";

const K = t.keys;
const timeZone = "Europe/Bratislava";
const date = "2026-03-29";
const actions = { busy: false, run: async () => {}, saved: () => {} };

const key: StreamKey = {
  id: "demo",
  date,
  network: "alpha",
  account: "Demo",
  keyHint: "…demo",
  eventUrl: "",
  source: "admin",
  status: "active",
  createdAt: "2026-03-29T01:15:00Z",
  updatedAt: "2026-03-29T01:15:00Z",
  updatedBy: null,
};

describe("stream key tables", () => {
  it.each(["active", "disabled", "used", "purged"] as const)("offers the same actions for a %s key", (status) => {
    const rows = [{ ...key, status }];

    const today = renderToStaticMarkup(
      <Destinations
        date={date}
        view={destinations(rows, null)}
        actions={actions}
        runId={null}
        timeZone={timeZone}
        restream={false}
        upcoming={[]}
      />,
    );

    const history = renderToStaticMarkup(<KeyTable rows={rows} timeZone={timeZone} actions={actions} />);

    for (const html of [today, history]) {
      expect(html).toContain("03:15");
      expect(html.includes(K.editAction)).toBe(status === "active" || status === "disabled");
      expect(html.includes(K.revealAction)).toBe(status !== "purged");
      expect(html.includes(K.disableAction)).toBe(status === "active");
      expect(html.includes(K.enableAction)).toBe(status === "disabled");
      expect(html).toContain(K.deleteAction);
    }
  });

  it("shows a scheduler only the masked key without action controls", () => {
    const html = renderToStaticMarkup(<KeyTable rows={[key]} timeZone={timeZone} />);
    expect(html).toContain(key.keyHint);
    expect(html).not.toContain("<button");
  });
});
