import { useEffect, useId, useRef, useState } from "react";
import type { CeoEvent } from "../lib/events";
import { formatEventTime } from "../lib/eventTime";
import { downloadReport, listEventReports, type PurchaseReport } from "../lib/finance";
import EventAttendance from "./EventAttendance";
import "./EventDetails.css";

/** Show event information and its existing private purchase-report documents. */
export type EventDetailsEvent = Pick<CeoEvent, "event_id" | "event_name" | "starts_at">
  & Partial<Pick<CeoEvent, "event_type" | "location" | "description" | "ends_at">>;

export default function EventDetails({ event, organizationId, identifierLabel, attendanceOnly = false, onAttendanceChanged, onManageCheckIn, onClose }: {
 event: EventDetailsEvent;
 organizationId: string;
 identifierLabel: string;
 attendanceOnly?: boolean;
 onAttendanceChanged?: () => void;
 onManageCheckIn?: () => void;
 onClose: () => void;
}) {
 const dialog = useRef<HTMLDialogElement>(null);
 const titleId = useId();
 const [closing, setClosing] = useState(false);
 const closeTimer=useRef<number | undefined>(undefined);
 const [attempt, setAttempt] = useState(0);
 const [result, setResult] = useState<{attempt:number; reports:PurchaseReport[]; error:string} | null>(null);
 const [selected, setSelected] = useState<PurchaseReport | null>(null);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState("");
 const current = result?.attempt === attempt ? result : null;
 useEffect(()=>{
  const node=dialog.current;
  const previous=document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const overflow=document.body.style.overflow;
  node?.showModal();document.body.style.overflow="hidden";
  return ()=>{window.clearTimeout(closeTimer.current);node?.close();document.body.style.overflow=overflow;if(previous?.isConnected)previous.focus();};
 },[]);
 function close() {
  if(closing)return;
  if(window.matchMedia("(prefers-reduced-motion: reduce)").matches){onClose();return;}
  setClosing(true);closeTimer.current=window.setTimeout(onClose,160);
 }
 useEffect(()=>{
  if (attendanceOnly) return;
  const controller=new AbortController();
  void listEventReports(organizationId,event.event_id,controller.signal).then(reports=>{
   if(!controller.signal.aborted)setResult({attempt,reports,error:""});
  }).catch(error=>{if(!controller.signal.aborted)setResult({attempt,reports:[],error:error instanceof Error ? error.message : "Unable to load documents."});});
  return ()=>controller.abort();
 },[organizationId,event.event_id,attempt,attendanceOnly]);
 async function download(report:PurchaseReport) {
  if(busy)return;
  setBusy(true);setError("");
  try {
   const {url}=await downloadReport(organizationId,report.id);
   const response=await fetch(url,{cache:"no-store",credentials:"omit"});
   if(!response.ok)throw new Error("Unable to download the document. Please try again.");
   const objectUrl=URL.createObjectURL(await response.blob());
   const link=document.createElement("a");link.href=objectUrl;link.download=report.filename;
   document.body.append(link);link.click();link.remove();
   window.setTimeout(()=>URL.revokeObjectURL(objectUrl),60000);
  }catch(error){setError(error instanceof Error ? error.message : "Unable to download document.");}
  finally{setBusy(false);}
 }
 return <dialog ref={dialog} className={`event-details${attendanceOnly ? " event-details--attendance" : ""}${closing ? " is-closing" : ""}`} aria-labelledby={titleId} onCancel={event=>{event.preventDefault();close();}}>
  <header><div>{attendanceOnly && <p className="event-attendance-context">Event attendance</p>}<h2 id={titleId}>{event.event_name}</h2>
   {attendanceOnly && <p>{formatEventTime(event, true)}</p>}
  </div><button type="button" autoFocus aria-label="Close event details" onClick={close}>×</button></header>
  {!attendanceOnly && <p>{formatEventTime(event, true)}{event.event_type ? ` · ${event.event_type}` : ""}</p>}
  {!attendanceOnly && event.location && <p>{event.location}</p>}
  {!attendanceOnly && event.description && <p className="event-details-description">{event.description}</p>}
  {onManageCheckIn && <button className="event-primary event-details-check-in" type="button" onClick={onManageCheckIn}>Manage check-in</button>}
  <EventAttendance key={event.event_id} organizationId={organizationId} eventId={event.event_id} showManualEntry={attendanceOnly} onAttendanceChanged={onAttendanceChanged} identifierLabel={identifierLabel} />
  {!attendanceOnly && <section aria-labelledby={`${titleId}-reports`}><h3 id={`${titleId}-reports`}>Purchase reports &amp; documents</h3>
   {!current ? <p role="status">Loading documents…</p> : current.error ? <div><p role="alert">{current.error}</p><button type="button" onClick={()=>setAttempt(n=>n+1)}>Retry documents</button></div> : !current.reports.length ? <p>No purchase reports linked to this event yet.</p> : <ul className="event-document-list">{current.reports.map(report=><li key={report.id}><button className="event-document-title" type="button" aria-expanded={selected?.id===report.id} onClick={()=>{setSelected(selected?.id===report.id ? null : report);setError("");}}>{report.title}</button><small>{report.filename} · {report.uploader} · {report.date}</small>{selected?.id===report.id && <div className="event-document-content">{report.notes && <p>{report.notes}</p>}<button type="button" disabled={busy} onClick={()=>void download(report)}>{busy ? "Downloading…" : "Download document"}</button></div>}</li>)}</ul>}
   {error && <p role="alert">{error}</p>}
  </section>}
 </dialog>;
}
