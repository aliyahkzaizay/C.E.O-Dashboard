import { useEffect, useId, useRef, useState } from "react";
import { academicYearLabel, currentAcademicStartYear, loadClubAcademicStartYear } from "../lib/academicYear";
import { getSupabase } from "../lib/supabase";

export default function ClubAcademicYearSettings({ clubId, canEdit }: { clubId: string; canEdit: boolean }) {
  const id = useId();
  const savingRef = useRef(false);
  const [saved, setSaved] = useState<number | null>();
  const [draft, setDraft] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const automatic = currentAcademicStartYear();
  const ready = saved !== undefined;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const year = await loadClubAcademicStartYear(clubId, controller.signal);
        if (controller.signal.aborted) return;
        setSaved(year);
        setDraft(year === null ? "" : String(year));
      } catch {
        if (!controller.signal.aborted) setError("Couldn’t load the academic year.");
      }
    }
    void load();
    return () => controller.abort();
  }, [clubId, attempt]);

  async function save() {
    if (!canEdit || !ready || savingRef.current) return;
    const year = draft === "" ? null : Number(draft);
    if (year !== null && (!Number.isInteger(year) || year < 2000 || year > 2099)) {
      setError("Enter a starting year from 2000 through 2099.");
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { error } = await getSupabase().rpc("set_club_academic_year", {
        p_organization_id: clubId, p_start_year: year,
      });
      if (error) throw error;
      setSaved(year);
      setNotice("Academic year saved.");
    } catch {
      setError("Couldn’t save the academic year. Try again.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>Academic year</h2>
      {ready && <p><strong>{academicYearLabel(saved ?? automatic)}</strong>{saved === null ? " · Automatic" : ""}</p>}
      {!ready && !error && <p role="status">Loading academic year…</p>}
      {ready && canEdit && (
        <form className="create-club-form" onSubmit={event => { event.preventDefault(); void save(); }}>
          <fieldset disabled={saving}>
            <label htmlFor={id}>Starting year</label>
            <input id={id} type="number" min="2000" max="2099" step="1" value={draft}
              placeholder={String(automatic)} aria-describedby={`${id}-help`}
              onChange={event => { setDraft(event.target.value); setNotice(""); setError(""); }} />
            <p id={`${id}-help`}>The academic year runs from August 1 through July 31. Leave blank to follow the current year automatically.</p>
            <div className="create-club-actions">
              <button type="submit" disabled={draft === (saved === null ? "" : String(saved))}>
                {saving ? "Saving…" : "Save academic year"}
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {!ready && error && <button type="button" onClick={() => { setError(""); setAttempt(value => value + 1); }}>Retry</button>}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
