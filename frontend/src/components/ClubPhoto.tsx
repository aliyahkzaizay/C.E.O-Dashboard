import { useEffect, useId, useRef, useState } from "react";
import ClubPhotoCrop from "./ClubPhotoCrop";
import { clubPhotoTypes, saveClubPhoto, validateClubPhoto } from "../lib/clubPhoto";

export function ClubAvatar({ name, url }: { name: string; url?: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join("").toUpperCase();
  return <span className="club-avatar" aria-hidden="true">{url ? <img src={url} alt="" /> : initials || "C"}</span>;
}

export function ClubPhotoField({ name, currentUrl, file, onChange, onSaveCrop }: {
  name: string;
  currentUrl?: string;
  file: File | null | undefined;
  onChange: (file: File | null | undefined) => void;
  onSaveCrop?: (file: File) => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [cropSource, setCropSource] = useState<File>();
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ file: File; url: string }>();
  useEffect(() => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setPreview({ file, url: reader.result });
    };
    reader.readAsDataURL(file);
    return () => reader.abort();
  }, [file]);

  const url = file ? (preview?.file === file ? preview.url : undefined) : file === undefined ? currentUrl : undefined;

  return (
    <div className="club-photo-field">
      <ClubAvatar name={name} url={url} />
      <div>
        <strong>Club profile picture <small>Optional</small></strong>
        <div className="club-photo-actions">
          <label className="club-photo-upload">
            {url ? "Replace photo" : "Upload photo"}
            <input className="sr-only" ref={input} type="file" accept={clubPhotoTypes.join(",")}
              onChange={event => {
                const chosen = event.target.files?.[0];
                if (!chosen) return;
                event.target.value = "";
                if (!validateClubPhoto(chosen)) {
                  setError("Choose a PNG, JPG, or WebP up to 5 MB.");
                  return;
                }
                setError("");
                setCropSource(chosen);
              }} />
          </label>
          {(file || (currentUrl && file !== null)) && (
            <button type="button" onClick={() => { setError(""); onChange(currentUrl ? null : undefined); input.current?.focus(); }}>
              Remove
            </button>
          )}
        </div>
        {error ? <p role="alert">{error}</p> : <small>PNG, JPG, or WebP · Up to 5 MB</small>}
      </div>
      {cropSource && (
        <ClubPhotoCrop file={cropSource} saveImmediately={!!onSaveCrop} onCancel={() => setCropSource(undefined)} onApply={async cropped => {
          if (onSaveCrop) await onSaveCrop(cropped);
          else onChange(cropped);
          setCropSource(undefined);
        }} />
      )}
    </div>
  );
}

type ClubPhotoSettingsProps = {
  organizationId: string; name: string; photoUrl?: string; onSaved: () => void;
};

export function ClubPhotoSettings({ canEdit, ...props }: ClubPhotoSettingsProps & { canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="club-profile-summary">
      <ClubAvatar name={props.name} url={props.photoUrl} />
      <h2>{props.name}</h2>
      {canEdit && <button className="club-profile-edit" type="button" aria-label="Edit club profile"
        onClick={() => setEditing(true)}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m15 5 4 4M4 20l4-.8L20 7l-3-3L5 16l-1 4Z" />
        </svg>
      </button>}
      {canEdit && editing && <ClubProfileEdit {...props} onClose={() => setEditing(false)} />}
    </div>
  );
}

function ClubProfileEdit({ organizationId, name, photoUrl, onSaved, onClose }: ClubPhotoSettingsProps & {
  onClose: () => void;
}) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  return (
    <dialog ref={dialog} className="club-photo-crop club-profile-dialog" aria-labelledby={title}
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
      <h2 id={title}>Club profile</h2>
      <p>{name}</p>
      <form className="create-club-form" aria-busy={busy} onSubmit={async event => {
        event.preventDefault();
        if (!removing || inFlight.current) return;
        inFlight.current = true;
        setBusy(true);
        setError("");
        setNotice("");
        try {
          await saveClubPhoto(organizationId, null);
          onSaved();
          setRemoving(false);
          setNotice("Club photo removed.");
        } catch {
          setError("Couldn’t remove the club photo. Please try again.");
        } finally {
          inFlight.current = false;
          setBusy(false);
        }
      }}>
        <fieldset disabled={busy}>
          <ClubPhotoField name={name} currentUrl={photoUrl} file={removing ? null : undefined} onChange={value => {
            setRemoving(value === null); setError(""); setNotice("");
          }} onSaveCrop={async cropped => {
            setError("");
            setNotice("");
            await saveClubPhoto(organizationId, cropped);
            setRemoving(false);
            onSaved();
            setNotice("Club photo saved.");
          }} />
          {removing && <div className="create-club-actions">
            <button type="submit">{busy ? "Removing…" : "Remove photo"}</button>
            <button type="button" onClick={() => { setRemoving(false); setError(""); }}>Cancel</button>
          </div>}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
      </form>
      <div className="create-club-actions">
        <button type="button" disabled={busy} onClick={onClose}>Done</button>
      </div>
    </dialog>
  );
}
