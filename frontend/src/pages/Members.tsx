import { useEffect, useId, useRef, useState } from "react";
import { useAttendanceReport } from "../hooks/useAttendanceReport";
import { useEngagement } from "../hooks/useEngagement";
import type { EngagementReport } from "../lib/attendanceAnalytics";
import type { Club } from "../hooks/useClubs";
import { archiveMember, listMembers } from "../lib/members";
import type { Member, MemberPage } from "../lib/members";
import ClubEngagementSettings from "../components/ClubEngagementSettings";
import MemberDetails from "../components/MemberDetails";
import MemberImport from "../components/MemberImport";
import MemberForm from "../components/MemberForm";
import "./Members.css";

/** Native popover escapes the scrollable table and closes on outside click or Escape. */
function MemberActions({ name, busy, onEdit, onRemove }: { name: string; busy: boolean; onEdit: () => void; onRemove: () => void }) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  return <>
    <button className="member-row-actions" type="button" disabled={busy} popoverTarget={id} aria-label={`Actions for ${name}`} onClick={event => {
      const rect = event.currentTarget.getBoundingClientRect();
      if (panel.current) {
        panel.current.style.left = `${Math.max(8, Math.min(rect.right - 160, window.innerWidth - 168))}px`;
        panel.current.style.top = `${Math.max(8, rect.bottom + 104 > window.innerHeight ? rect.top - 104 : rect.bottom + 4)}px`;
      }
    }}><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg></button>
    <div id={id} popover="auto" ref={panel} className="member-edit-popover">
      <button type="button" autoFocus onClick={() => { panel.current?.hidePopover(); onEdit(); }}>Edit member</button>
      <button className="member-remove-action" type="button" onClick={() => { panel.current?.hidePopover(); onRemove(); }}>Remove member</button>
    </div>
  </>;
}

function MemberEngagementInsights({ state, onViewMember, settings }: {
  state?: { report?: EngagementReport; error?: string };
  onViewMember: (id: string) => void;
  settings?: { clubId: string; onSaved: () => void };
}) {
  const report = state?.report;
  const active = report?.active ?? 0;
  const inactive = report?.inactive ?? 0;
  const total = report?.members.length ?? 0;
  const categories = [
    { label: "Active", count: active, key: "active" },
    { label: "Inactive", count: inactive, key: "inactive" },
    { label: "Not enough data", count: total - active - inactive, key: "pending" },
  ];
  const top = report?.members
    .filter(member => member.percentage !== null && member.attended_events > 0)
    .toSorted((a, b) => (b.percentage ?? 0) - (a.percentage ?? 0) ||
      b.attended_events - a.attended_events || a.name.localeCompare(b.name))
    .slice(0, 5) ?? [];

  return <aside className="member-insights" aria-label="Engagement analytics">
    <section className="member-card member-engagement-card">
      <h2>Member Breakdown</h2>
      {!state ? <p role="status">Loading engagement…</p>
        : state.error ? <p role="alert">{state.error}</p>
        : report?.threshold == null ? <p>{settings ? "Set the attendance rate required to be active." : "The club owner hasn’t set an attendance requirement yet."}</p>
        : total === 0 ? <p>No members on the roster yet.</p>
        : <>
          <div className="member-engagement-bar" aria-hidden="true">
            {categories.map(({ count, key }) => count > 0 && (
              <span key={key} className={`member-engagement-${key}`} style={{ width: `${count / total * 100}%` }} />
            ))}
          </div>
          <dl className="member-engagement-counts">
            {categories.map(({ label, count, key }) => (
              <div key={key}><dt><span className={`member-engagement-${key}`} aria-hidden="true" />{label}</dt><dd>{count}</dd></div>
            ))}
          </dl>
        </>}
      {settings && <details className="member-engagement-settings">
        <summary>Engagement settings</summary>
        <ClubEngagementSettings clubId={settings.clubId} onSaved={settings.onSaved} />
      </details>}
    </section>
    <section className="member-card member-engagement-card">
      <h2>Top Engaged Members</h2>
      {!state || state.error ? null
        : report?.threshold == null ? <p>Set a threshold to see member engagement.</p>
        : top.length === 0 ? <p>No eligible check-ins in this period.</p>
        : <>
          <p>Ranked by attendance rate · Last 6 months</p>
          <ol className="member-engagement-ranking">{top.map(member => (
            <li key={member.member_id}>
              <div><button type="button" className="member-name-link" aria-haspopup="dialog" onClick={() => onViewMember(member.member_id)}>{member.name}</button>
                <small>{member.attended_events} of {member.eligible_events} events attended</small></div>
              <strong>{member.percentage}%</strong>
            </li>
          ))}</ol>
        </>}
    </section>
  </aside>;
}

/** Display only the selected club's roster; parent keys this page by club ID. */
export default function Members({ club, initiallyAdding = false }: { club: Club; initiallyAdding?: boolean }) {
  const { attendance, latestMonth } = useAttendanceReport(club.organization_id);
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState("");
  const [rosterCount, setRosterCount] = useState<{ attempt: number; total?: number; error?: string } | null>(null);
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [engagementRevision, setEngagementRevision] = useState(0);
  const engagement = useEngagement(club.organization_id, attempt + engagementRevision);
  const engagementByMember = new Map(engagement?.report?.members.map(member => [member.member_id, member.status]));
  const [result, setResult] = useState<{ key: string; data?: MemberPage; error?: string } | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Member | null>(null);
  const [adding, setAdding] = useState(initiallyAdding);
  const [notice, setNotice] = useState("");
  const [removeError, setRemoveError] = useState("");
  const [removing, setRemoving] = useState(false);
  const removalInFlight = useRef(false);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const addButton = useRef<HTMLButtonElement>(null);
  const term = search.trim();
  const key = JSON.stringify([term, offset, attempt]);
  const current = result?.key === key ? result : null;
  const data = current?.data;
  const loading = !current;
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timer = window.setTimeout(() => {
    void listMembers(club.organization_id, offset, controller.signal, term).then(data => {
      if (!active) return;
      if (offset > 0 && offset >= data.total) { setOffset(Math.max(0, Math.ceil(data.total / 40) - 1) * 40); return; }
      setResult({ key, data });
    }).catch(error => {
      if (active) setResult({ key, error: error instanceof Error ? error.message : "Unable to load members." });
    });
    }, term ? 250 : 0);
    return () => { active = false; window.clearTimeout(timer); controller.abort(); };
  }, [club.organization_id, offset, key, term]);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    void listMembers(club.organization_id, 0, controller.signal, "", 1).then(page => {
      if (active) setRosterCount({ attempt, total: page.total });
    }).catch(() => {
      if (active) setRosterCount({ attempt, error: "Count unavailable" });
    });
    return () => { active = false; controller.abort(); };
  }, [club.organization_id, attempt]);
  function changeSearch(value: string) { setSearch(value); setOffset(0); }
  function closeForm() { setEditing(null); setAdding(false); addButton.current?.focus(); }
  async function removeMember(member: Member) {
    if (removalInFlight.current || !window.confirm(`Remove ${member.name} from the roster? Their attendance history will be kept.`)) return;
    removalInFlight.current = true;
    setRemoving(true);
    setNotice("");
    setRemoveError("");
    try {
      await archiveMember(club.organization_id, member.member_id);
      if (editing?.member_id === member.member_id) closeForm();
      if (selectedMemberId === member.member_id) setSelectedMemberId(null);
      setAttempt(n => n + 1);
      setNotice(`${member.name} was removed from the roster.`);
    } catch (error) {
      setRemoveError(error instanceof Error ? error.message : "Unable to remove this member.");
    } finally {
      removalInFlight.current = false;
      setRemoving(false);
    }
  }
  const externalLabel = club.matching_method === "external_id" ? club.member_identifier_label : "External member ID";
  return <div className="members-page">
    {selectedMemberId && <MemberDetails key={selectedMemberId} organizationId={club.organization_id} memberId={selectedMemberId} identifierLabel={externalLabel} onClose={() => setSelectedMemberId(null)} onEdit={member => { setSelectedMemberId(null); setAdding(false); setEditing(member); setNotice(""); }} />}
    <div className="member-metrics">
      <section className="member-card member-metric"><span className="metric-dot" aria-hidden="true" /><div><h2>Total Members</h2><strong>{rosterCount?.attempt === attempt ? rosterCount.total ?? "—" : "—"}</strong><p>{rosterCount?.attempt === attempt && rosterCount.error ? rosterCount.error : "Current roster"}</p></div></section>
      <section className="member-card member-metric">
        <span className="metric-dot muted" aria-hidden="true" />
        <div><h2>Monthly Attendance</h2>
          <strong>{latestMonth?.total_attendees.toLocaleString() ?? "—"}</strong>
          <p>{latestMonth ? latestMonth.no_events ? "No past events this month" : "Check-ins this month"
            : attendance ? "Attendance unavailable" : "Loading…"}</p>
        </div>
      </section>
      <section className="member-card member-metric"><span className="metric-dot muted" aria-hidden="true" /><div><h2>Active Members</h2><strong>{engagement?.report?.active ?? "—"}</strong><p>Last 6 months</p></div></section>
    </div>
    <div className="members-grid">
      <section className="member-card member-roster" aria-labelledby="roster-heading">
        <div className="member-section-heading"><h2 id="roster-heading">Member Roster</h2><div className="member-roster-actions"><button type="button" disabled={importing} onClick={() => { setImporting(true); setEditing(null); setAdding(false); setNotice(""); }}>Import members</button><button ref={addButton} disabled={importing} className="member-primary" type="button" aria-expanded={adding} onClick={() => { setEditing(null); setAdding(true); setNotice(""); }}>+ Add member</button></div></div>
        <div className="member-search"><label htmlFor="member-search">Search members</label><div><input id="member-search" type="search" placeholder="Name, email, or external ID" maxLength={100} value={search} onChange={event => changeSearch(event.target.value)} aria-controls="member-results" autoComplete="off" />{search && <button type="button" onClick={() => changeSearch("")}>Clear search</button>}</div></div>
        {importing && <MemberImport organizationId={club.organization_id} identifierLabel={externalLabel} onClose={() => { setImporting(false); addButton.current?.focus(); }} onImported={() => { changeSearch(""); setAttempt(n => n + 1); }} />}
        {(adding || editing) && <MemberForm key={editing?.member_id ?? "new"} member={editing ?? undefined} organizationId={club.organization_id} identifierLabel={externalLabel} onCancel={closeForm} onSaved={() => { const wasEditing = !!editing; closeForm(); if (!wasEditing) changeSearch(""); setAttempt(n => n + 1); setNotice(wasEditing ? "Member updated successfully." : "Member added successfully."); }} />}
        {notice && <p className="member-success" role="status">{notice}</p>}
        {removeError && <p role="alert">{removeError}</p>}
        <div id="member-results" aria-busy={loading}>
          <p className="member-search-summary" role="status">{term && data ? `${data.total} matching ${data.total === 1 ? "member" : "members"}` : ""}</p>
          {loading ? <p className="member-empty" role="status">{term ? "Searching members…" : "Loading members…"}</p> : current?.error ? <div className="member-empty"><p role="alert">{current.error}</p><button type="button" onClick={() => setAttempt(n => n + 1)}>Retry</button></div> : data && data.total === 0 ? <div className="member-empty"><h3>{term ? "No matching members" : "No members yet"}</h3><p>{term ? "Try a different name, email, or external ID." : "Add your first member to start building this club’s roster."}</p>{term && <button type="button" onClick={() => changeSearch("")}>Clear search</button>}</div> : data && <>
            <div className="member-table-scroll" tabIndex={0} role="region" aria-label="Member roster table"><table><thead><tr><th>Name</th><th>Email</th><th>{externalLabel}</th><th>Status</th><th className="member-actions-column" scope="col">Actions</th></tr></thead><tbody>{data.items.map(member => {
              const status = engagementByMember.get(member.member_id);
              const statusLabel = status === "active" ? "Active" : status === "inactive" ? "Inactive"
                : status === "not_enough_data" ? "Not enough data" : !engagement ? "Loading…"
                : engagement.error ? "Unavailable" : engagement.report?.threshold === null ? "Threshold not set" : "Not enough data";
              const missing = club.matching_method === "email" ? !member.email : !member.external_member_id;
              return <tr key={member.member_id}><td className="member-name"><button className="member-name-link" type="button" aria-haspopup="dialog" onClick={() => setSelectedMemberId(member.member_id)}>{member.name}</button>{missing && <span className="member-identifier-notice">{club.member_identifier_label} not provided</span>}</td><td>{member.email ?? "—"}</td><td>{member.external_member_id ?? "—"}</td><td><span className={`member-badge engagement-${status === "active" || status === "inactive" ? status : "pending"}`}>{statusLabel}</span></td><td className="member-actions-column"><MemberActions name={member.name} busy={removing} onRemove={() => void removeMember(member)} onEdit={() => { setAdding(false); setEditing(member); setNotice(""); }} /></td></tr>;
            })}</tbody></table></div>
            <div className="member-pagination"><p>{offset + 1}–{offset + data.items.length} of {data.total} {term ? "matches" : "members"}</p><div><button type="button" disabled={offset === 0} onClick={() => setOffset(n => Math.max(0, n - 40))}>Previous</button><span>Page {Math.floor(offset / 40) + 1} of {Math.ceil(data.total / 40)}</span><button type="button" disabled={offset + 40 >= data.total} onClick={() => setOffset(n => n + 40)}>Next</button></div></div>
          </>}
        </div>
      </section>
      <MemberEngagementInsights state={engagement} onViewMember={setSelectedMemberId}
        settings={club.access_role === "owner" ? {
          clubId: club.organization_id, onSaved: () => setEngagementRevision(value => value + 1),
        } : undefined} />
    </div>
  </div>;
}
