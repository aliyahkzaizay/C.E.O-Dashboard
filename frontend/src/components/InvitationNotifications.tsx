import { useEffect, useId, useRef, useState } from "react";
import { getSupabase } from "../lib/supabase";
import "./InvitationNotifications.css";

type PendingInvitation = {
  invitation_id: string;
  organization_id: string;
  organization_name: string;
  inviter_name: string | null;
};

export default function InvitationNotifications({ onJoined }: { onJoined: (id: string) => void }) {
  const panelId = useId();
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const accepting = useRef(false);
  const [invites, setInvites] = useState<PendingInvitation[] | null>(null);
  const [loadingError, setLoadingError] = useState(false);
  const [actionError, setActionError] = useState("");
  const [joining, setJoining] = useState<string>();
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let controller: AbortController | undefined;
    async function load() {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      try {
        const { data, error } = await getSupabase().rpc("list_my_pending_invitations").abortSignal(request.signal);
        if (error) throw error;
        if (!request.signal.aborted) {
          setInvites(data ?? []);
          setLoadingError(false);
        }
      } catch {
        if (!request.signal.aborted) setLoadingError(true);
      }
    }
    function refreshVisible() {
      if (document.visibilityState === "visible") void load();
    }
    void load();
    const timer = window.setInterval(refreshVisible, 60_000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      controller?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [refresh]);

  async function accept(invite: PendingInvitation) {
    if (accepting.current) return;
    accepting.current = true;
    setJoining(invite.invitation_id);
    setActionError("");
    try {
      const { data, error } = await getSupabase().rpc("accept_my_pending_invitation", { p_invitation_id: invite.invitation_id });
      if (error || data !== invite.organization_id) throw new Error("Acceptance unavailable");
      setInvites(current => current?.filter(row => row.organization_id !== data) ?? []);
      panel.current?.hidePopover();
      trigger.current?.focus();
      onJoined(data);
    } catch {
      setActionError("Couldn’t accept this invitation. Check your pending invitations before trying again.");
    } finally {
      accepting.current = false;
      setJoining(undefined);
      setRefresh(value => value + 1);
    }
  }

  const count = invites?.length ?? 0;

  return (
    <div className="invitation-notifications">
      <button ref={trigger} className="invitation-bell" type="button" popoverTarget={panelId}
        aria-label={count ? `Notifications, ${count} pending ${count === 1 ? "invitation" : "invitations"}` : "Notifications"}
        onClick={() => { setActionError(""); setRefresh(value => value + 1); }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
        </svg>
        {count > 0 && <span className="invitation-bell-count" aria-hidden="true">{count > 99 ? "99+" : count}</span>}
      </button>
      <div ref={panel} id={panelId} popover="auto" className="invitation-notification-panel" role="region" aria-labelledby={titleId}>
        <h2 id={titleId}>Club invitations</h2>
        {loadingError && <p role="alert">Couldn’t load invitations. <button type="button" onClick={() => setRefresh(value => value + 1)}>Retry</button></p>}
        {actionError && <p role="alert">{actionError}</p>}
        {!loadingError && (invites === null ? <p role="status">Loading invitations…</p> : invites.length === 0 ? <p>No pending invitations.</p> : (
          <ul>
            {invites.map(invite => (
              <li key={invite.invitation_id}>
                <div><strong>{invite.organization_name}</strong>{invite.inviter_name && <p>Invited by {invite.inviter_name}</p>}</div>
                <button type="button" disabled={joining !== undefined} onClick={() => void accept(invite)}>
                  {joining === invite.invitation_id ? "Joining…" : "Accept invitation"}
                </button>
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  );
}
