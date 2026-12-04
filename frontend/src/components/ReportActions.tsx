import { useId, useRef } from "react";

/** A light-dismiss popover keeps report actions out of the table's layout. */
export default function ReportActions({ title, disabled, onDownload, onDelete }: {
  title: string;
  disabled: boolean;
  onDownload: () => void;
  onDelete?: () => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);

  function positionPopover() {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect || !popover.current) return;
    const height = onDelete ? 100 : 56;
    popover.current.style.left = `${Math.max(8, Math.min(rect.right - 160, window.innerWidth - 168))}px`;
    popover.current.style.top = `${rect.bottom + height + 14 <= window.innerHeight
      ? rect.bottom + 6
      : Math.max(8, rect.top - height - 6)}px`;
  }

  function choose(action: () => void) {
    popover.current?.hidePopover();
    trigger.current?.focus();
    action();
  }

  return <>
    <button ref={trigger} type="button" className="finance-more" disabled={disabled} aria-label={`Actions for ${title}`} popoverTarget={id} onClick={positionPopover}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
    </button>
    <div ref={popover} id={id} popover="auto" className="finance-report-popover">
      <button type="button" disabled={disabled} aria-label={`Download ${title}`} onClick={() => choose(onDownload)}>Download</button>
      {onDelete && <button type="button" className="finance-report-delete" disabled={disabled} aria-label={`Delete ${title}`} onClick={() => choose(onDelete)}>Delete report</button>}
    </div>
  </>;
}
