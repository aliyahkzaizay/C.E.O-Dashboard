import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { getSupabase } from "../lib/supabase";

type Officer = {
  user_id: string;
  full_name: string | null;
  club_role: string | null;
  access_role: "owner" | "admin";
};

type AccessAction = "transfer" | "remove";

function OfficerRow({ officer, organizationId, canEdit, changing, onAccessChange }: {
  officer: Officer;
  organizationId: string;
  canEdit: boolean;
  changing: boolean;
  onAccessChange: (action: AccessAction) => void;
}) {
  const menuId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [role, setRole] = useState(officer.club_role);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const name = officer.full_name || "Name unavailable";

  function chooseAccess(action: AccessAction) {
    menu.current?.hidePopover();
    trigger.current?.focus();
    onAccessChange(action);
  }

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
        <>
          <button ref={trigger} type="button" className="club-officer-more" popoverTarget={menuId}
            aria-label={`Actions for ${name}`} disabled={changing} onClick={event => {
              const rect = event.currentTarget.getBoundingClientRect();
              if (!menu.current) return;
              const height = officer.access_role === "admin" ? 130 : 52;
              menu.current.style.left = `${Math.max(8, Math.min(rect.right - 190, window.innerWidth - 198))}px`;
              menu.current.style.top = `${rect.bottom + height + 14 <= window.innerHeight
                ? rect.bottom + 6 : Math.max(8, rect.top - height - 6)}px`;
            }}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
              <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
            </svg>
          </button>
          <div ref={menu} id={menuId} popover="auto" className="club-officer-menu" aria-label={`Actions for ${name}`}>
            <button type="button" onClick={() => { menu.current?.hidePopover(); setDraft(role ?? ""); }}>Edit role</button>
            {officer.access_role === "admin" && <>
              <button type="button" disabled={changing} onClick={() => chooseAccess("transfer")}>Transfer ownership</button>
              <button type="button" className="club-officer-danger" disabled={changing} onClick={() => chooseAccess("remove")}>Remove access</button>
            </>}
          </div>
        </>
      ) : (
        <form className="club-role-form" onSubmit={save} aria-busy={saving}>
          <input autoFocus aria-label={`Club role for ${name}`} placeholder="e.g. Treasurer"
            value={draft} maxLength={80} onChange={event => setDraft(event.target.value)} disabled={saving} />
          <button type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
          <button type="button" disabled={saving} onClick={() => { setDraft(null); setError(""); }}>Cancel</button>
          {error && <p role="alert">{error}</p>}
        </form>
      ))}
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

  async function changeAccess(officer: Officer, action: AccessAction) {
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
              changing={changing} onAccessChange={action => void changeAccess(officer, action)} />
          ))}
        </ul>
      ) : <p>No officers to display.</p>}
    </section>
  );
}
