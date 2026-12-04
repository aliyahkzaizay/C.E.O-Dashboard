import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { getSupabase } from "../lib/supabase";

type Officer = {
  user_id: string;
  full_name: string | null;
  club_role: string | null;
  access_role: "owner" | "admin";
};

function OfficerRow({ officer, organizationId, canEdit, accessActions }: { officer: Officer; organizationId: string; canEdit: boolean; accessActions?: React.ReactNode }) {
  const [role, setRole] = useState(officer.club_role);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const name = officer.full_name || "Name unavailable";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || draft === null || saving) return;
    const nextRole = draft.trim() || null;
    setSaving(true);
    setError("");
    try {
      const { error: saveError } = await getSupabase().rpc("set_organization_officer_role", {
        p_organization_id: organizationId,
        p_user_id: officer.user_id,
        p_club_role: nextRole,
      });
      if (saveError) throw saveError;
      setRole(nextRole);
      setDraft(null);
    } catch {
      setError("Couldn’t save this role. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <li>
      <div className="club-officer-details">
        <strong>{name}</strong>
        <span>{role || (officer.access_role === "owner" ? "Owner" : "Officer")}</span>
      </div>
      {canEdit && (draft === null ? (
        <button type="button" aria-label={`Edit club role for ${name}`} onClick={() => setDraft(role ?? "")}>Edit role</button>
      ) : (
        <form className="club-role-form" onSubmit={save} aria-busy={saving}>
          <input autoFocus aria-label={`Club role for ${name}`} placeholder="e.g. Treasurer"
            value={draft} maxLength={80} onChange={event => setDraft(event.target.value)} disabled={saving} />
          <button type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
          <button type="button" disabled={saving} onClick={() => { setDraft(null); setError(""); }}>Cancel</button>
          {error && <p role="alert">{error}</p>}
        </form>
      ))}
      {accessActions}
    </li>
  );
}

export default function ClubOfficers({ organizationId, canEdit, onTransfer }: {
  organizationId: string;
  canEdit: boolean;
  onTransfer: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; officers: Officer[] } | { attempt: number; error: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { data, error } = await getSupabase().rpc("list_organization_officers", {
          p_organization_id: organizationId,
        }).abortSignal(controller.signal);
        if (error) throw error;
        if (!controller.signal.aborted) setResult({ attempt, officers: (data ?? []) as Officer[] });
      } catch {
        if (!controller.signal.aborted) setResult({ attempt, error: "Couldn’t load club officers." });
      }
    }
    void load();
    return () => controller.abort();
  }, [organizationId, attempt]);

  const [changing, setChanging] = useState(false);
  const [accessError, setAccessError] = useState("");

  async function changeAccess(officer: Officer, action: "transfer" | "remove") {
    if (!canEdit || changing) return;
    const name = officer.full_name || "this officer";
    if (!window.confirm(action === "transfer"
      ? `Transfer ownership to ${name}? You will stay on as an officer.`
      : `Remove club access for ${name}?`)) return;
    setChanging(true);
    setAccessError("");
    try {
      const { error } = await getSupabase().rpc("manage_organization_officer", {
        p_organization_id: organizationId,
        p_user_id: officer.user_id,
        p_action: action,
      });
      if (error) throw error;
      setAttempt(value => value + 1);
      if (action === "transfer") onTransfer();
    } catch {
      setAccessError("Couldn’t update officer access. Refresh the team list and try again.");
    } finally {
      setChanging(false);
    }
  }

  const current = result?.attempt === attempt ? result : null;

  return (
    <section className="club-officers" aria-labelledby="club-officers-heading">
      <h2 id="club-officers-heading">Club officers</h2>
      {accessError && <p role="alert">{accessError}</p>}
      {!current ? <p role="status">Loading club officers…</p> : "error" in current ? (
        <><p role="alert">{current.error}</p><button type="button" onClick={() => setAttempt(value => value + 1)}>Retry</button></>
      ) : current.officers.length ? (
        <ul className="account-clubs">
          {current.officers.map(officer => (
            <OfficerRow key={officer.user_id} officer={officer} organizationId={organizationId} canEdit={canEdit}
              accessActions={canEdit && officer.access_role === "admin" && (
                <div className="club-role-form">
                  <button type="button" disabled={changing} onClick={() => void changeAccess(officer, "transfer")}>Transfer ownership</button>
                  <button type="button" disabled={changing} onClick={() => void changeAccess(officer, "remove")}>Remove access</button>
                </div>
              )} />
          ))}
        </ul>
      ) : <p>No officers to display.</p>}
    </section>
  );
}
