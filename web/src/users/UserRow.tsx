import { useState } from "react";
import { api, type UserAccount, type UserPatch } from "../api";
import { t } from "../i18n";
import { ActionMenu, type Actions, FormDialog, newPassword } from "../ui";
import { RoleSelect } from "./RoleSelect";

const U = t.users;

export function UserRow({ user, actions }: { user: UserAccount; actions: Actions }) {
  const [resetting, setResetting] = useState(false);
  const update = (patch: UserPatch) => void actions.run(() => api.updateUser(user.id, patch), U.updated);

  async function reset(form: FormData) {
    await api.updateUser(user.id, { password: String(form.get("password")) });
    setResetting(false);
    actions.saved(U.updated);
  }

  return (
    <tr>
      <td>{user.email}</td>
      <td>
        <RoleSelect
          label={U.roleFor(user.email)}
          value={user.role}
          onChange={(role) => update({ role })}
          needsPassword={user.needsPassword}
          disabled={actions.busy}
        />
      </td>
      <td>{accountState(user)}</td>
      <td>
        <ActionMenu
          label={U.actionsFor(user.email)}
          busy={actions.busy}
          actions={[
            { label: U.resetPassword, onSelect: () => setResetting(true) },
            { label: user.active ? U.disable : U.enable, onSelect: () => update({ active: !user.active }) },
          ]}
        />
        {resetting && (
          <FormDialog title={U.resetPassword} onClose={() => setResetting(false)} onSubmit={reset}>
            <label>
              {U.newPassword(user.email)}
              <input {...newPassword} name="password" />
            </label>
          </FormDialog>
        )}
      </td>
    </tr>
  );
}

function accountState(user: UserAccount) {
  if (!user.active) return U.disabled;

  return user.needsPassword ? U.pending : U.active;
}
