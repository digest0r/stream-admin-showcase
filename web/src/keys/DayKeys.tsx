/** One day's keys, newest last, with what an admin can do to each; read-only for schedulers. */
import { useCallback, useEffect, useState } from "react";
import { api, type KeyList, type StreamKey } from "../api";
import { t } from "../i18n";
import { useAction, useToast } from "../ui";
import { KeyTable } from "./KeyTable";

const K = t.keys;

export function DayKeys({
  date,
  readOnly = false,
  onLoaded,
  onChanged,
}: {
  date: string;
  readOnly?: boolean;
  onChanged: () => void;
  onLoaded?: (keys: StreamKey[]) => void;
}) {
  const [list, setList] = useState<KeyList | null>(null);
  const flash = useToast();

  const reload = useCallback(
    () =>
      api
        .dayKeys(date)
        .then((loaded) => {
          setList(loaded);
          onLoaded?.(loaded.keys);
        })
        .catch((reason: Error) => flash(reason.message, "error")),
    [date, onLoaded, flash],
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  const actions = useAction(() => {
    onChanged();
    return reload();
  });

  return (
    <section className="day-keys" aria-label={K.dayTitle}>
      {list ? (
        <KeyTable rows={list.keys} timeZone={list.timeZone} actions={readOnly ? undefined : actions} />
      ) : (
        <p className="loading">{K.loading}</p>
      )}
    </section>
  );
}
