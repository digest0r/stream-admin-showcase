import { createContext } from "react";

/** Moving a key can change both the monthly history and the upcoming dates. */
export const HistoryKeys = createContext({ revision: 0, keysChanged: () => {} });
