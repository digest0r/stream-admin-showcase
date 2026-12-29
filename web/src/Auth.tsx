import { type SubmitEvent, useState } from "react";
import { type AuthUser, api } from "./api";
import { t } from "./i18n";
import { LanguageSelect } from "./i18n/LanguageSelect";
import { newPassword, useToast } from "./ui";

export function Login({
  email,
  needsPassword,
  onLogin,
}: {
  email: string;
  needsPassword: boolean;
  onLogin: (user: AuthUser) => void;
}) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const flash = useToast();
  const [busy, setBusy] = useState(false);

  const submitLabel = needsPassword ? t.auth.setupSubmit : t.auth.signIn;

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    if (needsPassword && password !== confirmation) {
      flash(t.auth.passwordMismatch, "error");
      return;
    }

    setBusy(true);
    flash("");

    try {
      const { user } = await (needsPassword ? api.setupPassword(password) : api.login(email, password));
      onLogin(user);
    } catch (reason) {
      flash((reason as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-shell">
      <form className="login-card" onSubmit={submit}>
        <span className="wordmark">{t.app.name}</span>
        <h1>{needsPassword ? t.auth.setupTitle : t.auth.title}</h1>
        <p className="quiet-text">{needsPassword ? t.auth.setupLead : t.auth.lead}</p>
        <label>
          {t.auth.email}
          <input value={email} readOnly autoComplete="username" />
        </label>
        <label>
          {t.auth.password}
          <input
            {...(needsPassword
              ? newPassword
              : { type: "password", autoComplete: "current-password", maxLength: 256, required: true })}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {needsPassword && (
          <label>
            {t.auth.confirmPassword}
            <input {...newPassword} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
          </label>
        )}
        <button type="submit" className="primary" disabled={busy || !password}>
          {busy ? t.common.working : submitLabel}
        </button>
        <LanguageSelect />
      </form>
    </main>
  );
}
