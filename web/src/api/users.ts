/** Dashboard accounts, managed by admins. */
import type { Role } from "./auth";
import { at, getJson, send } from "./client";

export type UserAccount = {
  id: string;
  email: string;
  role: Role;
  active: boolean;
  needsPassword: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
};

export type UserPatch = { role?: Role; active?: boolean; password?: string };

export const usersApi = {
  users: () => getJson<{ users: UserAccount[] }>("/api/users"),
  createUser: (body: { email: string; role: Role; password?: string }) => send("/api/users", "POST", body),
  updateUser: (id: string, patch: UserPatch) => send(at("/api/users", id), "PATCH", patch),
};
