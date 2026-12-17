import { DashboardDataContext } from "../hooks/useDashboardData";
import InvitationNotifications from "../components/InvitationNotifications";
import AppearanceSettings from "../components/AppearanceSettings";
import { useAppearance } from "../hooks/useAppearance";
import { useEffect, useState } from "react";
import CreateClubForm from "../components/CreateClubForm";
import JoinClubForm from "../components/JoinClubForm";
import AccountSettings from "../components/AccountSettings";
import ClubAcademicYearSettings from "../components/ClubAcademicYearSettings";
import { ClubPhotoSettings } from "../components/ClubPhoto";
import { useClubPhoto } from "../hooks/useClubPhoto";
import ClubOfficers from "../components/ClubOfficers";
import ClubInvitations from "../components/ClubInvitations";
import { useClubs } from "../hooks/useClubs";
import { useDashboardNavigation, type DashboardView as DashboardNavView } from "../hooks/useDashboardNavigation";
import DashboardLayout from "../components/DashboardLayout";
import "./Dashboard.css";
import Members from "./Members";
import Home from "./Home";
import Finance from "./Finance";
import Events, { type EventsReturnState } from "./Events";
import EventCheckIn from "./EventCheckIn";
import type { CeoEvent } from "../lib/events";

type DashboardProps = {
  fullName: string; accountCreatedAt: string;
  userId: string; email: string; onSignOut: () => Promise<void>;
  isSigningOut: boolean; error: string;
  pendingInvitation: string;
  onClearInvitation: () => void;
};

type DashboardView = DashboardNavView | "events";
const invitationAcceptedMessage = "Invitation accepted. Your club is now available.";

type EventsHistoryState = {
  eventsReturn?: EventsReturnState;
  checkInOrigin?: { clubId: string; eventId: string };
};

/** Displays Home, club creation, invitation acceptance, or account settings in the shared layout. */
export default function Dashboard({ userId, email, fullName, accountCreatedAt, onSignOut, isSigningOut, error, pendingInvitation, onClearInvitation }: DashboardProps) {
  const [dashboardCache] = useState(() => new Map());
  const { appearance, updateAppearance, storageError } = useAppearance(userId);
  const { clubs, isLoading, error: clubsError, retry } = useClubs(userId);
  const { view, clubId: selectedId, checkInEventId, navigate } = useDashboardNavigation();
  const [eventToEdit, setEventToEdit] = useState<CeoEvent | null>(null);
  const [eventsHeaderActions, setEventsHeaderActions] = useState<HTMLDivElement | null>(null);
  const [memberFormOpen, setMemberFormOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"account" | "appearance" | "team">("account");
  const [focusInvitations, setFocusInvitations] = useState(false);
  const [message, setMessage] = useState("");
  const selectedClub = clubs.find(club => club.organization_id === selectedId) ?? clubs[0];
  const { photoUrl, refreshPhoto } = useClubPhoto(selectedClub?.organization_id);
  const activeView: DashboardView = pendingInvitation ? "join" : (view as DashboardView);
  const isEventsList = activeView === "events" && !checkInEventId;
  const eventsHistory = window.history.state as EventsHistoryState | null;
  const eventsReturn = selectedClub && eventsHistory?.eventsReturn?.clubId === selectedClub.organization_id
    ? eventsHistory.eventsReturn : undefined;

  // Browser history restores pages, not unfinished forms or transient notices.
  useEffect(() => {
    function clearTransientState() {
      setMemberFormOpen(false); setEventToEdit(null); setFocusInvitations(false); setMessage("");
    }
    window.addEventListener("popstate", clearTransientState);
    return () => window.removeEventListener("popstate", clearTransientState);
  }, []);

  useEffect(() => {
    if (message !== invitationAcceptedMessage) return;
    const timeout = window.setTimeout(() => setMessage(""), 3000);
    return () => window.clearTimeout(timeout);
  }, [message]);

  function show(next: DashboardView, clubId = selectedClub?.organization_id ?? null, eventId: string | null = null, historyState: EventsHistoryState | null = null) { onClearInvitation(); navigate(next as DashboardNavView, clubId, eventId, historyState); setMessage(""); setMemberFormOpen(false); setEventToEdit(null); setFocusInvitations(false); }

  function openCheckIn(state: EventsReturnState) {
    window.history.replaceState({ ...window.history.state, eventsReturn: state }, "");
    show("events", state.clubId, state.eventId, {
      checkInOrigin: { clubId: state.clubId, eventId: state.eventId },
    });
  }

  function backToEvents() {
    const origin = eventsHistory?.checkInOrigin;
    if (origin && origin.clubId === selectedClub?.organization_id && origin.eventId === checkInEventId) {
      window.history.back();
    } else {
      show("events");
    }
  }
  function joined(id: string) {
    show("home", id);
    setMessage(invitationAcceptedMessage); retry();
  }

  return (
    <DashboardDataContext.Provider value={dashboardCache}>
    <DashboardLayout
      showClock={!isEventsList}
      pageActionsRef={isEventsList && selectedClub && !isLoading && !clubsError ? setEventsHeaderActions : undefined}
      title={activeView === "finance" ? "Finance" : activeView === "members" ? "Members" : activeView === "events" ? (checkInEventId ? "Event check-in" : "Events") : activeView === "settings" ? "Settings" : activeView === "join" ? "Join a club" : activeView === "create" ? "Create a club" : `Welcome${fullName.trim() ? `, ${fullName.trim().split(/\s+/)[0]}` : ""}`}
      clubSelector={{
        clubs, photoUrl, selectedClubId: selectedClub?.organization_id ?? null,
        onSelectClub: id => show(activeView === "members" || activeView === "settings" || activeView === "events" || activeView === "finance" ? activeView : "home", id),
        clubsLoading: isLoading, clubsError, onRetryClubs: retry,
        onCreateClub: () => show("create"), onJoinClub: () => show("join"),
        onHome: () => show("home"), onMembers: () => show("members"), onEvents: () => show("events"), onFinance: () => show("finance"), onSettings: () => show("settings"), activeView,
      }}
      notifications={<InvitationNotifications key={userId} onJoined={joined} />}
      overview={activeView === "home" && !isLoading && !clubsError && selectedClub ? (
        <div className="dashboard-club-actions" role="group" aria-label="Quick actions">
          {selectedClub.access_role === "owner" && (
            <button type="button" onClick={() => { show("settings"); setSettingsTab("team"); setFocusInvitations(true); }}>Invite Officer</button>
          )}
          <button className="dashboard-add-member" type="button" onClick={() => { show("members"); setMemberFormOpen(true); }}>+ Add Member</button>
        </div>
      ) : undefined}
      onSignOut={onSignOut} isSigningOut={isSigningOut}
    >
      {error && <p role="alert">{error}</p>}
      {activeView === "finance" ? (
        isLoading ? <p role="status">Loading your clubs…</p> : clubsError ? <section className="dashboard-welcome"><p role="alert">{clubsError}</p><button type="button" onClick={retry}>Retry</button></section> : selectedClub ? <Finance key={selectedClub.organization_id} club={selectedClub} /> : <section className="dashboard-welcome"><h2>Select a club to view Finance</h2><p>Create a club or accept an invitation to get started.</p><button type="button" onClick={() => show("create")}>Create a club</button><button type="button" onClick={() => show("join")}>Join a club</button></section>
      ) : activeView === "members" ? (
        isLoading ? <p role="status">Loading your clubs…</p> : clubsError ? <section className="dashboard-welcome"><p role="alert">{clubsError}</p><button className="club-retry" onClick={retry}>Retry</button></section> : selectedClub ? <Members key={selectedClub.organization_id} club={selectedClub} initiallyAdding={memberFormOpen} /> : <section className="dashboard-welcome"><h2>Select a club to view members</h2><p>Create a club or accept an invitation to get started.</p><div className="welcome-club-actions"><button onClick={() => show("create")}>Create a club</button><button onClick={() => show("join")}>Join a club</button></div></section>
            ) : activeView === "events" ? (
        isLoading ? <p role="status">Loading your clubs…</p> : clubsError ? <section className="dashboard-welcome"><p role="alert">{clubsError}</p><button className="club-retry" onClick={retry}>Retry</button></section> : selectedClub ? (checkInEventId
          ? <EventCheckIn key={`${selectedClub.organization_id}:${checkInEventId}`} organizationId={selectedClub.organization_id} eventId={checkInEventId}
              identifierLabel={selectedClub.matching_method === "external_id" ? selectedClub.member_identifier_label : "External member ID"}
              onBack={backToEvents} />
          : <Events key={selectedClub.organization_id} club={selectedClub} initialEvent={eventToEdit}
              headerActions={eventsHeaderActions} returnState={eventsReturn} onCheckIn={openCheckIn} />) : <section className="dashboard-welcome"><h2>Select a club to view events</h2><p>Create a club or accept an invitation to get started.</p><div className="welcome-club-actions"><button onClick={() => show("create")}>Create a club</button><button onClick={() => show("join")}>Join a club</button></div></section>
      ) : activeView === "create" ? (
        <CreateClubForm onCancel={() => show("home")} onCreated={(id, photoFailed) => {
          show("home", id);
          setMessage(photoFailed ? "Club created. The photo couldn’t be uploaded. You can add it in Settings → Team." : "Club created. You are its owner.");
          retry();
        }} />
      ) : activeView === "join" ? (
        <JoinClubForm key={pendingInvitation || "manual"} initialToken={pendingInvitation} email={email} onJoined={joined} onCancel={() => show("home")} />
      ) : activeView === "settings" ? (
        <div className="settings-page">
          <div className="settings-tabs" role="tablist" aria-label="Settings sections">
            {(["account", "appearance", "team"] as const).map(tab => (
              <button key={tab} type="button" role="tab" id={`settings-tab-${tab}`} aria-selected={settingsTab === tab} aria-controls={`settings-panel-${tab}`} tabIndex={settingsTab === tab ? 0 : -1}
                onClick={() => { setSettingsTab(tab); setFocusInvitations(false); }}
                onKeyDown={event => {
                  const tabs = ["account", "appearance", "team"] as const;
                  const index = tabs.indexOf(tab);
                  const next = event.key === "ArrowRight" ? tabs[(index + 1) % 3] : event.key === "ArrowLeft" ? tabs[(index + 2) % 3] : event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[2] : null;
                  if (next) { event.preventDefault(); setSettingsTab(next); setFocusInvitations(false); document.getElementById(`settings-tab-${next}`)?.focus(); }
                }}>{tab[0].toUpperCase() + tab.slice(1)}</button>
            ))}
          </div>
          <div role="tabpanel" id="settings-panel-account" aria-labelledby="settings-tab-account" hidden={settingsTab !== "account"}>
            <AccountSettings fullName={fullName} email={email} accountCreatedAt={accountCreatedAt} clubs={clubs} isLoading={isLoading} error={clubsError} onRetry={retry} />
          </div>
          <div role="tabpanel" id="settings-panel-appearance" aria-labelledby="settings-tab-appearance" hidden={settingsTab !== "appearance"}>
            <div className="dashboard-welcome settings-appearance"><AppearanceSettings appearance={appearance} onChange={updateAppearance} storageError={storageError} /></div>
          </div>
          <div role="tabpanel" id="settings-panel-team" aria-labelledby="settings-tab-team" hidden={settingsTab !== "team"}>
            {settingsTab === "team" && (isLoading ? <p role="status">Loading your clubs…</p> : clubsError ? <section className="dashboard-welcome"><p role="alert">{clubsError}</p><button className="club-retry" onClick={retry}>Retry</button></section> : !selectedClub ? (
              <section className="dashboard-welcome"><h2>Your team</h2><p>Create a club or accept an invitation to see its team settings.</p></section>
            ) : (
              <section className="dashboard-welcome team-settings" key={selectedClub.organization_id} aria-label="Club team">
                <ClubPhotoSettings organizationId={selectedClub.organization_id} name={selectedClub.organization_name}
                  photoUrl={photoUrl} onSaved={refreshPhoto} canEdit={selectedClub.access_role === "owner"} />
                <ClubAcademicYearSettings clubId={selectedClub.organization_id} canEdit={selectedClub.access_role === "owner"} />
                <ClubOfficers key={selectedClub.organization_id} organizationId={selectedClub.organization_id} canEdit={selectedClub.access_role === "owner"} onTransfer={retry} />
                {selectedClub.access_role === "owner" && (
                  <div ref={node => {
                    if (node && focusInvitations) node.querySelector<HTMLInputElement>("input[type=email]")?.focus();
                  }}>
                    <ClubInvitations organizationId={selectedClub.organization_id} />
                  </div>
                )}
              </section>
            ))}
          </div>
        </div>
      ) : !isLoading && !clubsError && selectedClub ? (
        <>
          {message && <p role="status">{message}</p>}
          <Home key={selectedClub.organization_id} club={selectedClub}
            onMembers={() => show("members")} onFinance={() => show("finance")} onEvents={() => show("events")} onEditEvent={event => { show("events"); setEventToEdit(event); }} />
        </>
      ) : (
        <section className="dashboard-welcome">
          {message && <p role="status">{message}</p>}
          {isLoading ? <p role="status">Loading your clubs…</p> : clubsError ? (
            <><h2>Unable to load your clubs</h2><p role="alert">{clubsError}</p><button className="club-retry" type="button" onClick={retry}>Retry</button></>
          ) : selectedClub ? (
            <><h2>{selectedClub.organization_name}</h2><p>Your club workspace starts here.</p></>
          ) : (
            <><h2>Welcome to C.E.O.</h2><p>Create a club or accept an invitation to get started.</p>
              <div className="welcome-club-actions"><button type="button" onClick={() => show("create")}>Create a club</button><button type="button" onClick={() => show("join")}>Join a club</button></div>
            </>
          )}
        </section>
      )}
    </DashboardLayout>
    </DashboardDataContext.Provider>
  );
}
