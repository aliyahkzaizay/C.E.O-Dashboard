import { useInvalidateDashboardData } from "../hooks/useDashboardData";
import { listEvents, type CeoEvent } from "../lib/events";
import { useEffect, useState } from "react";
import type { Club } from "../hooks/useClubs";
import ReportActions from "../components/ReportActions";
import FinanceTrend from "../components/FinanceTrend";
import FinanceForm from "../components/FinanceForm";
import OpeningBalance from "../components/OpeningBalance";
import FinanceBudgets from "../components/FinanceBudgets";
import { budgetExpenses, listBudgets, totalSpent, type Budget } from "../lib/budgets";
import { today, type FinanceSettings } from "../lib/finance";
import { financeCategories, loadFinance, summarizeFinance, saveFinanceSettings, createTransaction, editTransaction, uploadReport, downloadReport, deleteReport as removeReport, money, relationLabel, type PurchaseReport, type FinanceTransaction } from "../lib/finance";
import "./Finance.css";
/** Load persisted club finances; only confirmed responses update the visible records. */
export default function Finance({ club }: { club: Club }) {
 const invalidateDashboard = useInvalidateDashboardData(club.organization_id);
 const [tab, setTab] = useState<"overview" | "budgets">("overview");
 const [budgetState, setBudgetState] = useState<{ budgets: Budget[]; error: string }>();
 const [budgetAttempt, setBudgetAttempt] = useState(0);
 useEffect(() => {
  const controller = new AbortController();
  void listBudgets(club.organization_id, controller.signal).then(budgets => {
   if (!controller.signal.aborted) setBudgetState({ budgets, error: "" });
  }).catch(error => {
   if (!controller.signal.aborted) setBudgetState({ budgets: [], error: error instanceof Error ? error.message : "Unable to load budgets." });
  });
  return () => controller.abort();
 }, [club.organization_id, budgetAttempt]);
 const activeBudget = budgetState?.budgets.find(budget => budget.status === "active");
 const [eventAttempt, setEventAttempt] = useState(0);
 const [eventResult, setEventResult] = useState<{ key: string; items: CeoEvent[]; error: string } | null>(null);
 const eventKey = `${club.organization_id}:${eventAttempt}`;
 const currentEvents = eventResult?.key === eventKey ? eventResult : null;
 const clubEvents = currentEvents?.items ?? [];
 // Load every page; abort and ignore stale responses when switching clubs or retrying.
 useEffect(() => {
  const controller = new AbortController();
  async function loadEvents() {
   try {
    const items: CeoEvent[] = [];
    let offset = 0;
    while (!controller.signal.aborted) {
     const page = await listEvents(club.organization_id, offset, controller.signal, true, 100);
     items.push(...page.items);
     offset += page.items.length;
     if (offset >= page.total) break;
     if (!page.items.length) throw new Error("The event list changed. Please retry.");
    }
    if (!controller.signal.aborted) setEventResult({ key: eventKey, items, error: "" });
   } catch (error) {
    if (!controller.signal.aborted) setEventResult({ key: eventKey, items: [], error: error instanceof Error ? error.message : "Unable to load events." });
   }
  }
  void loadEvents();
  return () => controller.abort();
 }, [club.organization_id, eventKey]);
 const [settings, setSettings] = useState<FinanceSettings | null>(null);
 const [setupOpen, setSetupOpen] = useState(false);
 const [transactions, setTransactions] = useState<FinanceTransaction[]>([]);
 const [reports, setReports] = useState<PurchaseReport[]>([]);
 const [editing, setEditing] = useState<FinanceTransaction>();
 const [form, setForm] = useState<"income" | "expense" | "report" | null>(null);
 const [query, setQuery] = useState("");
 const [kind, setKind] = useState("");
 const [category, setCategory] = useState("");
 const [fromDate, setFromDate] = useState("");
 const [toDate, setToDate] = useState("");
 const [notice, setNotice] = useState("");
 const [loadState, setLoadState] = useState<{key:string; error:string} | null>(null);
 const [attempt, setAttempt] = useState(0);
 const [busy, setBusy] = useState(false);
 const [actionError, setActionError] = useState("");
 const key = `${club.organization_id}:${attempt}`;
 useEffect(()=>{
  const controller = new AbortController();
  void loadFinance(club.organization_id,controller.signal).then(data=>{
   if (controller.signal.aborted) return;
   setSettings(data.settings); setTransactions(data.transactions); setReports(data.reports);
   setLoadState({key,error:""});
  }).catch(error=>{if (!controller.signal.aborted) setLoadState({key,error:error instanceof Error ? error.message : "Unable to load finances."});});
  return ()=>controller.abort();
 },[club.organization_id,key]);
 useEffect(()=>{
  if(!notice)return;
  const timer=window.setTimeout(()=>setNotice(""),4500);
  return ()=>window.clearTimeout(timer);
 },[notice]);
 function refresh() { setForm(null); setSetupOpen(false); setActionError(""); setNotice(""); setAttempt(n=>n+1); }
 const withEvent = <T extends {eventId:string}>(row:T) => ({...row,eventName:clubEvents.find(event=>event.event_id===row.eventId)?.event_name});
 const activeTransactions = transactions.filter(row=>!row.voidedAt).map(withEvent);
 const legacyBudget = settings?.budget;
 const budget = activeBudget
  ? { cents: activeBudget.limit_cents, startDate: activeBudget.start_date, endDate: activeBudget.end_date }
  : legacyBudget;
 const budgetSpent = activeBudget ? totalSpent(budgetExpenses(activeBudget, transactions)) : budget ? activeTransactions.filter(row=>row.kind === "expense" && row.date>=budget.startDate && row.date<=budget.endDate).reduce((sum,row)=>sum+row.cents,0) : 0;
 const ledgerTotals = summarizeFinance(settings, transactions);
 const { balance } = ledgerTotals;
 const { income, expenses } = budget
  ? summarizeFinance(null, transactions.filter(row => row.date >= budget.startDate && row.date <= budget.endDate))
  : ledgerTotals;
 const totalsHeading = activeBudget?.name ?? (budget ? `FY ${budget.endDate.slice(0, 4)}` : "Finance totals");
 const displayedReports = reports.map(withEvent);
 const listedTransactions = transactions.filter(row => !(row.voidedAt && row.voidReason === "Replaced by an edit"));
 const filtered = listedTransactions.map(withEvent).filter(row=>(category === "legacy" ? !financeCategories.some(value=>value===row.category) : !category || row.category===category) && (!fromDate || row.date>=fromDate) && (!toDate || row.date<=toDate) && (!kind || row.kind===kind) && row.description.toLowerCase().includes(query.toLowerCase())).toSorted((a,b)=>b.date.localeCompare(a.date));
 const invalidDateRange = !!fromDate && !!toDate && fromDate>toDate;
 const hasLegacyCategories = listedTransactions.some(row=>!financeCategories.some(value=>value===row.category));
 const canEdit = club.access_role === "owner" || club.can_edit_finances === true;
 const canDelete = club.access_role === "owner";
 async function deleteReport(target: PurchaseReport) {
  if (!canDelete || busy) return;
  if (!window.confirm(`Delete "${target.title}" and its file? This does not change any transactions.`)) return;
  setBusy(true); setActionError(""); setNotice("");
  try {
   await removeReport(club.organization_id,target.id);
   setReports(rows=>rows.filter(row=>row.id!==target.id));
   setNotice("Report deleted.");
  } catch (error) { setActionError(error instanceof Error ? error.message : "Unable to delete report."); }
  finally { setBusy(false); }
 }
 async function getDocument(target: PurchaseReport) {
  if (busy) return;
  setBusy(true); setActionError("");
  try {
   const result = await downloadReport(club.organization_id,target.id);
   const response = await fetch(result.url,{cache:"no-store",credentials:"omit"});
   if (!response.ok) throw new Error("Unable to download this document. Its upload may be incomplete.");
   const url = URL.createObjectURL(await response.blob());
   const link = document.createElement("a"); link.href=url; link.download=target.filename;
   document.body.append(link); link.click(); link.remove();
   window.setTimeout(()=>URL.revokeObjectURL(url),60000);
  } catch (error) { setActionError(error instanceof Error ? error.message : "Unable to download report."); }
  finally { setBusy(false); }
 }
 function open(mode: "income" | "expense" | "report", transaction?: FinanceTransaction) { setEditing(transaction); setSetupOpen(false); setForm(mode); setNotice(""); }
 if (loadState?.key !== key) return <p role="status">Loading finances…</p>;
 if (loadState.error) return <section className="finance-panel"><p role="alert">{loadState.error}</p><button type="button" onClick={refresh}>Retry finances</button></section>;
 return <div className="finance-page">
 <nav className="finance-budget-nav" aria-label="Finance views">
  <button type="button" aria-pressed={tab === "overview"} onClick={() => setTab("overview")}>Overview</button>
  <button type="button" aria-pressed={tab === "budgets"} onClick={() => { setForm(null); setSetupOpen(false); setTab("budgets"); }}>Budgets</button>
 </nav>
 {tab === "budgets" ? (
  !budgetState ? <p role="status">Loading budgets…</p> : budgetState.error
   ? <section className="finance-panel"><p role="alert">{budgetState.error}</p><button type="button" onClick={() => { setBudgetState(undefined); setBudgetAttempt(n => n + 1); }}>Retry budgets</button></section>
   : <FinanceBudgets org={club.organization_id} clubName={club.organization_name} budgets={budgetState.budgets}
       transactions={transactions} canEdit={canEdit} legacy={legacyBudget ?? undefined} onSaved={saved => {
        setBudgetState(current => current ? { ...current, budgets: [saved, ...current.budgets.filter(row => row.id !== saved.id)]
          .sort((a, b) => b.end_date.localeCompare(a.end_date)) } : current);
       }} />
 ) : <>
 {canEdit && <div className="finance-actions"><button type="button" disabled={!settings} onClick={()=>open("income")}>+ Income</button><button className="finance-primary" type="button" disabled={!settings} onClick={()=>open("expense")}>+ Expense</button></div>}

 {!canEdit && <p>You can view finances and upload reports. Finance editing requires permission.</p>}
 <div className="finance-metrics"><OpeningBalance balance={balance} opening={settings?.openingCents} editing={setupOpen} canEdit={canEdit}
  onOpen={() => { setSetupOpen(true); setForm(null); }} onCancel={() => setSetupOpen(false)}
  onSave={async openingCents => {
   const startDate = settings?.startDate ?? transactions.reduce((earliest, row) => row.date < earliest ? row.date : earliest, today());
   const saved = await saveFinanceSettings(club.organization_id, { openingCents, startDate, budget: legacyBudget ?? null });
   invalidateDashboard("finance");
   setSettings(saved); setSetupOpen(false); setNotice("Opening balance saved.");
  }} />
  <section className="finance-panel finance-period-totals">
   <h2>{totalsHeading}</h2>
   <div className="finance-period-values">
    <div><h3>Total income</h3><strong>{money(income)}</strong></div>
    <div><h3>Total expenses</h3><strong>{money(expenses)}</strong></div>
   </div>
  </section>
 </div>
 {budget && (
  <section className="finance-panel">
   <div className="finance-heading">
    <h2>Club spending budget</h2>
    <button type="button" onClick={() => { setForm(null); setSetupOpen(false); setTab("budgets"); }}>View budget →</button>
   </div>
   <progress className="finance-budget-progress" aria-label="Budget used" max={budget.cents} value={Math.min(budgetSpent, budget.cents)} />
   <div className="finance-heading">
    <p>{budgetSpent > budget.cents ? `${money(budgetSpent - budget.cents)} over budget` : `${money(budget.cents - budgetSpent)} remaining`}</p>
    <p>Total budget {money(budget.cents)}</p>
   </div>
  </section>
 )}
 {notice && <p role="status" className="finance-notice">{notice}</p>}
 {actionError && <p role="alert">{actionError}</p>}
 {form && <FinanceForm key={editing?.id ?? form} initial={editing} mode={form} budget={activeBudget} events={clubEvents.filter(event=>!event.archived_at || event.event_id === editing?.eventId)} eventsLoading={!currentEvents} eventsError={currentEvents?.error ?? ""} onRetryEvents={()=>setEventAttempt(n=>n+1)} onCancel={()=>setForm(null)} onTransaction={async row=>{if (editing) {
   const { original, replacement } = await editTransaction(club.organization_id, editing.id, row);
   setTransactions(rows => [...rows.map(item => item.id === original.id ? original : item), replacement]);
  } else {
   const saved = await createTransaction(club.organization_id, row);
   setTransactions(rows => [...rows, saved]);
  }
  setForm(null);
  invalidateDashboard("finance");
  setNotice(editing ? "Transaction updated." : "Transaction saved.");}} onReport={async (row,file)=>{const saved=await uploadReport(club.organization_id,row,file);setReports(rows=>[saved,...rows]);setForm(null);setNotice("Report uploaded.");}} />}
 <FinanceTrend transactions={activeTransactions} />
 <section className="finance-panel">
  <div className="finance-heading">
   <div><h2>Purchase reports</h2><p>Receipts and supporting documents</p></div>
   <button type="button" className="finance-primary" onClick={()=>open("report")}>+ Upload report</button>
  </div>
  <div className="finance-table-wrap">
   <table>
    <thead><tr><th>Report</th><th>Related event</th><th>Uploaded by</th><th><span className="finance-sr">Actions</span></th></tr></thead>
    <tbody>{displayedReports.map(row=>(
     <tr key={row.id}>
      <td>
       <button type="button" className="finance-report-title" disabled={busy} aria-label={`Download ${row.title}`} onClick={()=>void getDocument(row)}>{row.title}</button>
       <small>Uploaded on: {row.date}</small>
       {row.notes.trim() && <p className="finance-report-notes">{row.notes}</p>}
      </td>
      <td>{row.eventId ? relationLabel(row) : "—"}</td>
      <td>{row.uploader}</td>
      <td><ReportActions title={row.title} disabled={busy} onDownload={()=>void getDocument(row)} onDelete={canDelete ? ()=>void deleteReport(row) : undefined} /></td>
     </tr>
    ))}</tbody>
   </table>
  </div>
  {!displayedReports.length && <p role="status">No purchase reports yet.</p>}
 </section>
 <section className="finance-panel"><div className="finance-heading"><h2>Transactions</h2><span className="finance-result-count" role="status">{filtered.length} {filtered.length===1 ? "transaction" : "transactions"}</span></div><div className="finance-filters"><label>Category<select value={category} onChange={event=>setCategory(event.target.value)}><option value="">All categories</option>{financeCategories.map(value=><option key={value}>{value}</option>)}{hasLegacyCategories && <option value="legacy">Other previous categories</option>}</select></label><label>Search<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search descriptions…" /></label><label>Income / Expense<select value={kind} onChange={e=>setKind(e.target.value)}><option value="">All types</option><option value="income">Income</option><option value="expense">Expenses</option></select></label><label>From<input type="date" value={fromDate} max={toDate || undefined} onChange={event=>setFromDate(event.target.value)} /></label><label>To<input type="date" value={toDate} min={fromDate || undefined} onChange={event=>setToDate(event.target.value)} /></label><button type="button" disabled={!category && !kind && !query && !fromDate && !toDate} onClick={()=>{setCategory("");setKind("");setQuery("");setFromDate("");setToDate("");}}>Clear filters</button></div>{invalidDateRange && <p role="alert">Choose an end date on or after the start date.</p>}{currentEvents?.error && <p role="alert">{currentEvents.error} <button type="button" onClick={()=>setEventAttempt(n=>n+1)}>Retry events</button></p>}<div className="finance-table-wrap"><table><thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Related to</th><th>Amount</th>{canEdit && <th><span className="finance-sr">Actions</span></th>}</tr></thead><tbody>{filtered.map(row=><tr key={row.id}><td>{row.date}</td><td>{row.description}{row.voidedAt && <small>Voided · {row.voidReason}</small>}</td><td><span className="finance-category-label">{row.category}</span></td><td>{relationLabel(row)}</td><td style={row.voidedAt ? {textDecoration:"line-through"} : undefined} className={row.kind === "income" ? "finance-income" : ""}>{row.kind === "income" ? "+" : "−"}{money(row.cents)}</td>{canEdit && <td>{!row.voidedAt && !(row.kind === "expense" && budgetState?.budgets.some(budget => budget.status === "archived" && row.date >= budget.start_date && row.date <= budget.end_date)) && (
   <button type="button" aria-label={`Edit ${row.description}`} onClick={() => {
    open(row.kind, row);
    requestAnimationFrame(() => document.getElementById("finance-form-title")?.scrollIntoView({ block: "nearest" }));
   }}>Edit</button>
  )}</td>}</tr>)}</tbody></table></div>{!filtered.length && <p role="status">No transactions match your filters.</p>}</section></> }</div>;
}
