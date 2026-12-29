import { useEffect, useState } from "react";
import { Login } from "./Auth";
import { type AuthContext, api, type Role } from "./api";
import { History } from "./history/History";
import { t } from "./i18n";
import { LanguageSelect } from "./i18n/LanguageSelect";
import { Schedule } from "./schedule/Schedule";
import { Setup } from "./setup/Setup";
import { Today } from "./today/Today";
import { useToast } from "./ui";
import { Users } from "./users/Users";
import { Videos } from "./videos/Videos";

type Screen = keyof typeof SCREENS;

const SCREENS = t.app.screens;

const ALLOWED: Record<Role, Screen[]> = {
  admin: ["today", "schedule", "videos", "history", "setup"],
  scheduler: ["schedule", "videos", "history"],
};

export function App() {
  const [auth, setAuth] = useState<AuthContext | null>(null);
  const flash = useToast();
  const role = auth?.user?.role;
  const [hash, setHash] = useState(() => location.hash);
  const screen = role ? fromHash(role, hash) : "today";
  const [live, setLive] = useState(false);

  useEffect(() => {
    void api
      .authContext()
      .then(setAuth)
      .catch((reason: Error) => flash(reason.message, "error"));
  }, [flash]);

  useEffect(() => {
    const sync = () => setHash(location.hash);
    sync();
    addEventListener("hashchange", sync);
    return () => removeEventListener("hashchange", sync);
  }, []);

  useEffect(() => {
    document.title = `${live ? `● ${t.app.onAir} · ` : ""}${SCREENS[screen]} · ${t.app.name}`;
  }, [screen, live]);

  if (!auth) return <p className="loading auth-loading">{t.auth.loading}</p>;

  if (!auth.user)
    return (
      <Login
        email={auth.accessEmail}
        needsPassword={auth.needsPassword}
        onLogin={(user) => setAuth({ ...auth, authenticated: true, needsPassword: false, user })}
      />
    );

  const allowed = ALLOWED[auth.user.role];

  return (
    <>
      <header className="bar">
        <span className="wordmark">{t.app.name}</span>
        <nav aria-label={t.app.nav}>
          {(Object.keys(SCREENS) as Screen[])
            .filter((name) => allowed.includes(name))
            .map((name) => (
              <a key={name} href={`#${name}`} aria-current={screen === name ? "page" : undefined}>
                {SCREENS[name]}
              </a>
            ))}
        </nav>
        {auth.user.role === "admin" && (
          <span className={`tally${live ? " on" : ""}`} role="status">
            {live ? t.app.onAir : t.app.offAir}
          </span>
        )}
        <LanguageSelect />
        <button
          type="button"
          className="link account"
          title={auth.user.email}
          onClick={() => {
            void api.logout().finally(() => setAuth({ ...auth, authenticated: false, user: null }));
          }}
        >
          {t.auth.logout}
        </button>
      </header>
      <main>
        {screen === "today" && <Today onLive={setLive} />}
        {screen === "schedule" && <Schedule />}
        {screen === "videos" && <Videos />}
        {screen === "history" && <History summary={auth.user.role === "scheduler"} />}
        {screen === "setup" && (
          <>
            <Setup />
            <Users />
          </>
        )}
      </main>
    </>
  );
}

/** The screen the URL names, when the role may see it; otherwise the role's home screen. */
function fromHash(role: Role, hash: string): Screen {
  const name = hash.slice(1) as Screen;
  if (name in SCREENS && ALLOWED[role].includes(name)) return name;

  return role === "admin" ? "today" : "schedule";
}
