/** Data a screen loads once per change of its inputs, with the error as text. */
import { type DependencyList, type Dispatch, type SetStateAction, useEffect, useState } from "react";
import { errorText } from "./format";

export type Loaded<T> = { value: T | null; error?: string; setValue: Dispatch<SetStateAction<T | null>> };

/** Runs `load` when `deps` change; a result that arrives after the inputs changed again is dropped. */
export function useLoaded<T>(load: () => Promise<T>, deps: DependencyList): Loaded<T> {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let current = true;
    setError(undefined);

    load()
      .then((result) => {
        if (current) setValue(result);
      })
      .catch((reason) => {
        if (current) setError(errorText(reason));
      });

    return () => {
      current = false;
    };
    // biome-ignore lint/correctness/useExhaustiveDependencies: the caller names what `load` depends on
  }, deps);

  return { value, error, setValue };
}
