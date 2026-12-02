import { accentPresets, type Appearance } from "../hooks/useAppearance";
import "./AppearanceSettings.css";

type Props = { appearance: Appearance; onChange: (next: Appearance) => void; storageError: string };
const themes = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
] as const;

export default function AppearanceSettings({ appearance, onChange, storageError }: Props) {
  return (
    <div className="appearance-settings">
      <fieldset className="appearance-options">
        <legend>Theme</legend>
        <div className="appearance-choices">
          {themes.map(({ value, label }) => (
            <button type="button" key={value} aria-pressed={appearance.theme === value} onClick={() => onChange({ ...appearance, theme: value })}>
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="appearance-options">
        <legend>Accent color</legend>
        <div className="appearance-choices">
          {accentPresets.map(({ id, label }) => (
            <button className="appearance-accent" type="button" key={id} data-accent={id}
              aria-pressed={appearance.accent === id} onClick={() => onChange({ ...appearance, accent: id })}>
              <span className="appearance-accent-swatch" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      {storageError && <p role="status">{storageError}</p>}
    </div>
  );
}
