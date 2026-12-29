import { chooseLanguage, LANGUAGES, lang, t } from ".";

export function LanguageSelect() {
  return (
    <select
      className="language"
      aria-label={t.app.language}
      value={lang}
      onChange={(event) => chooseLanguage(event.target.value)}
    >
      {Object.entries(LANGUAGES).map(([id, name]) => (
        <option key={id} value={id} lang={id}>
          {name}
        </option>
      ))}
    </select>
  );
}
