/** Signing in: who the Access identity is, the app session, the first password. */
import { getJson, send, sendJson } from "./client";

export type Role = "admin" | "scheduler";
export type AuthUser = { email: string; role: Role };

export type AuthContext = {
  accessEmail: string;
  authenticated: boolean;
  needsPassword: boolean;
  user: AuthUser | null;
};

export const authApi = {
  authContext: () => getJson<AuthContext>("/api/auth/context"),
  login: (email: string, password: string) =>
    sendJson<{ user: AuthUser }>("/api/auth/login", "POST", { email, password }),
  setupPassword: (password: string) => sendJson<{ user: AuthUser }>("/api/auth/setup-password", "POST", { password }),
  logout: () => send("/api/auth/logout", "POST", {}),
};
