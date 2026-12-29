import type { Role } from "../api";
import { t } from "../i18n";

type Props = {
  value: Role;
  onChange: (role: Role) => void;
  needsPassword?: boolean;
  id?: string;
  label?: string;
  disabled?: boolean;
};

const U = t.users;

/** An account without a password cannot become an admin: the Worker refuses it, so the option is disabled. */
export function RoleSelect({ id, value, onChange, needsPassword, label, disabled }: Props) {
  return (
    <select
      id={id}
      aria-label={label}
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value as Role)}
    >
      <option value="scheduler">{U.roles.scheduler}</option>
      <option value="admin" disabled={needsPassword}>
        {U.roles.admin}
      </option>
    </select>
  );
}
