import { useEffect, useId, useState } from "react";
import { getSupabase } from "../lib/supabase";

export default function ClubEngagementSettings({ clubId, onSaved }: { clubId: string; onSaved: () => void }) {
  const id = useId();
  const [threshold, setThreshold] = useState("");
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { data, error } = await getSupabase().from("organizations")
          .select("engagement_threshold").eq("organization_id", clubId).abortSignal(controller.signal).single();
        if (error) throw error;
        if (!controller.signal.aborted) {
          setThreshold(data.engagement_threshold === null ? "" : String(data.engagement_threshold));
          setReady(true);
        }
      } catch {
        if (!controller.signal.aborted) setError("Couldn’t load the engagement threshold.");
      }
    }
    void load();
    return () => controller.abort();
  }, [clubId]);

  async function save() {
    if (!ready || saving) return;
    const value = threshold === "" ? null : Number(threshold);
    if (value !== null && (!Number.isInteger(value) || value < 1 || value > 100)) {
      setError("Enter a whole percentage from 1 to 100.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { error } = await getSupabase().rpc("set_club_engagement_threshold", {
        p_organization_id: clubId, p_threshold: value,
      });
      if (error) throw error;
      setNotice(value === null ? "Engagement threshold cleared." : "Engagement threshold saved.");
      onSaved();
    } catch {
      setError("Couldn’t save the engagement threshold.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>Member engagement</h2>
      <p>Choose the attendance rate a member needs to be marked active over the last six months.</p>
      <form className="create-club-form" onSubmit={event => { event.preventDefault(); void save(); }}>
        <fieldset disabled={!ready || saving}>
          <label htmlFor={id}>Attendance rate required to be active (%)</label>
          <input id={id} type="number" min="1" max="100" step="1" value={threshold}
            onChange={event => { setThreshold(event.target.value); setNotice(""); }} />
          <p>Leave blank to turn off Active and Inactive labels.</p>
          <div className="create-club-actions"><button type="submit">{saving ? "Saving…" : "Save threshold"}</button></div>
        </fieldset>
      </form>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
