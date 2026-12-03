import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

const size = 512;

export default function ClubPhotoCrop({ file, saveImmediately, onApply, onCancel }: {
  file: File;
  saveImmediately: boolean;
  onApply: (file: File) => Promise<void>;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const title = useId();
  const [image, setImage] = useState<HTMLImageElement>();
  const [zoom, setZoom] = useState(1);
  const [x, setX] = useState(50);
  const [y, setY] = useState(50);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  useEffect(() => {
    const source = URL.createObjectURL(file);
    const photo = new Image();
    photo.onload = () => setImage(photo);
    photo.onerror = () => setError("This image couldn’t be opened. Try another photo.");
    photo.src = source;
    return () => {
      photo.onload = null;
      photo.onerror = null;
      URL.revokeObjectURL(source);
    };
  }, [file]);

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!image || !context) return;
    const side = Math.min(image.naturalWidth, image.naturalHeight) / zoom;
    const left = (image.naturalWidth - side) * x / 100;
    const top = (image.naturalHeight - side) * y / 100;
    context.clearRect(0, 0, size, size);
    context.drawImage(image, left, top, side, side, 0, 0, size, size);
  }, [image, x, y, zoom]);

  function applyCrop() {
    if (!image || !canvas.current || saving) return;
    setSaving(true);
    setError("");
    canvas.current.toBlob(async blob => {
      if (!blob) {
        setError("Couldn’t prepare the cropped photo. Please try again.");
        setSaving(false);
        return;
      }
      try {
        await onApply(new File([blob], "club-photo.png", { type: "image/png" }));
      } catch {
        setError("Couldn’t save the photo. Your crop is still here. Please try again.");
        setSaving(false);
      }
    }, "image/png");
  }

  return createPortal(
    <dialog className="club-photo-crop" ref={dialog} aria-labelledby={title} onCancel={event => {
      event.preventDefault();
      if (!saving) onCancel();
    }}>
      <h2 id={title}>Crop club photo</h2>
      <canvas ref={canvas} width={size} height={size} role="img" aria-label="Circular club photo preview" />
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={!image || saving}>
        <label>Zoom<input type="range" min="1" max="3" step="0.01" value={zoom} onChange={event => setZoom(event.target.valueAsNumber)} /></label>
        <label>Horizontal position<input type="range" min="0" max="100" value={x} onChange={event => setX(event.target.valueAsNumber)} /></label>
        <label>Vertical position<input type="range" min="0" max="100" value={y} onChange={event => setY(event.target.valueAsNumber)} /></label>
      </fieldset>
      <div className="create-club-actions">
        <button type="button" disabled={saving} onClick={onCancel}>Cancel</button>
        <button type="button" className="club-crop-apply" disabled={!image || saving} onClick={applyCrop}>
          {saving ? "Saving…" : saveImmediately ? "Save photo" : "Use cropped photo"}
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
