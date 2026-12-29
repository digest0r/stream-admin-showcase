import { type SubmitEvent, useCallback, useEffect, useState } from "react";
import { api, type Role, type UserAccount } from "../api";
import { t } from "../i18n";
import { newPassword, useAction, useToast } from "../ui";
import { RoleSelect } from "./RoleSelect";
import { UserRow } from "./UserRow";

const U = t.users;

export function Users() {
  const [users, setUsers] = useState<UserAccount[] | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("scheduler");
  const [password, setPassword] = useState("");
  const flash = useToast();
  const reload = useCallback(() => api.users().then((data) => setUsers(data.users)), []);

  useEffect(() => {
    void reload().catch((reason: Error) => flash(reason.message, "error"));
  }, [reload, flash]);

  const actions = useAction(reload);

  async function create(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    await actions.run(async () => {
      await api.createUser({ email, role, password: role === "scheduler" ? undefined : password });
      setEmail("");
      setPassword("");
    }, U.created);
  }

  return (
    <section className="integration" id="setup-users">
      <header className="integration-head">
        <h2 className="integration-title">{U.title}</h2>
        <p className="integration-purpose">{U.lead}</p>
      </header>
      <div className="integration-body">
        <form className="account-form" onSubmit={create}>
          <fieldset className="fields user-create" disabled={actions.busy}>
            <label>
              {U.email}
              <input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
            <label htmlFor="create-user-role">
              {U.role}
              <RoleSelect id="create-user-role" value={role} onChange={setRole} />
            </label>
            {role !== "scheduler" && (
              <label>
                {U.password}
                <input {...newPassword} value={password} onChange={(event) => setPassword(event.target.value)} />
              </label>
            )}
            <button type="submit" className="primary">
              {U.create}
            </button>
          </fieldset>
        </form>
        {!users ? (
          <p className="loading">{U.loading}</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table users-table">
              <thead>
                <tr>
                  <th>{U.email}</th>
                  <th>{U.role}</th>
                  <th>{U.state}</th>
                  <th>{U.actions}</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <UserRow key={user.id} user={user} actions={actions} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
