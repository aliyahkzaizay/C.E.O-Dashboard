import { useRef, useState, type FormEvent } from "react";
import { money } from "../lib/finance";

export default function OpeningBalance({ balance, opening, editing, canEdit, onOpen, onCancel, onSave }: {
  balance: number | null; opening?: number; editing: boolean; canEdit: boolean;
  onOpen: () => void; onCancel: () => void; onSave: (cents: number) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const pencil = useRef<HTMLButtonElement>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const value = new FormData(event.currentTarget).get("opening");
    const amount = Math.round(Number(value) * 100);
    if (!value || !Number.isSafeInteger(amount) || Math.abs(amount) > 999999999) {
      setError("Enter a valid opening balance.");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try { await onSave(amount); pencil.current?.focus(); }
    catch (err) { setError(err instanceof Error ? err.message : "Unable to save the opening balance."); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return (
    <section className="finance-panel">
      <div className="finance-heading">
        <h2>Club balance</h2>
        {canEdit && <button ref={pencil} type="button" className="budget-balance-pencil" aria-label="Edit opening balance"
          aria-expanded={editing} onClick={() => { setError(""); onOpen(); }} disabled={busy || editing}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m15 5 4 4M4 20l4-.8L20 7l-3-3L5 16l-1 4Z" /></svg>
        </button>}
      </div>
      {editing && canEdit ? <form onSubmit={save}>
        <fieldset disabled={busy}>
          <label>Opening balance ($)<input name="opening" type="number" step="0.01" min="-9999999.99" max="9999999.99" required autoFocus defaultValue={opening === undefined ? "" : opening / 100} /></label>
          {error && <p role="alert">{error}</p>}
          <div className="finance-actions">
            <button type="submit" className="finance-primary">{busy ? "Saving…" : "Save"}</button>
            <button type="button" onClick={() => { setError(""); onCancel(); queueMicrotask(() => pencil.current?.focus()); }}>Cancel</button>
          </div>
        </fieldset>
      </form> : <>
        <strong>{balance === null ? "—" : money(balance)}</strong>
        <p>{opening === undefined ? "Opening balance has not been set." : `Opening balance ${money(opening)}`}</p>
      </>}
    </section>
  );
}
