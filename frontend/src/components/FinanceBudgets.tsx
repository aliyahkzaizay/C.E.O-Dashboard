import { Fragment, useRef, useState } from "react";
import BudgetEditor from "./BudgetEditor";
import { allocated, budgetExpenses, bucketCost, closeBudget, copyBudget, itemCost, itemTotals, saveBudget, totalSpent, type Budget, type BudgetExpense, type BudgetPlan } from "../lib/budgets";
import { money, today, type FinanceTransaction } from "../lib/finance";
import { downloadFinanceReport } from "../lib/financeReportPdf";

function BudgetBreakdown({ budget, expenses }: { budget: Budget; expenses: BudgetExpense[] }) {
  const byBucket = new Map<string, number>();
  let unassigned = 0;
  for (const expense of expenses) {
    if (expense.bucket) byBucket.set(expense.bucket, (byBucket.get(expense.bucket) ?? 0) + expense.cents);
    else unassigned += expense.cents;
  }
  const spent = totalSpent(expenses);
  const stats = [
    ["Spending limit", budget.limit_cents], ["Spent", spent], ["Remaining", budget.limit_cents - spent],
  ] as const;

  function amounts(planned: number, spentAmount: number) {
    return <><td>{money(planned)}</td><td>{money(spentAmount)}</td><td className={spentAmount > planned ? "budget-negative" : undefined}>{money(planned - spentAmount)}</td></>;
  }
  return (
    <>
      <div className="finance-metrics budget-metrics">{stats.map(([label, value]) =>
        <div className="finance-panel" key={label}><p>{label}</p><strong>{money(value)}</strong></div>
      )}</div>
      <div className="finance-table-wrap">
        <table>
          <caption>Allocations by program and event</caption>
          <thead><tr><th scope="col">Program or bucket</th><th scope="col">Allocated</th><th scope="col">Spent</th><th scope="col">Remaining</th></tr></thead>
          <tbody>
            {budget.plan.map(program => <Fragment key={program.id}>
              <tr className="budget-subtotal"><th scope="row">{program.name} subtotal</th>{amounts(
                program.buckets.reduce((sum, bucket) => sum + bucketCost(bucket), 0),
                program.buckets.reduce((sum, bucket) => sum + (byBucket.get(bucket.id) ?? 0), 0),
              )}</tr>
              {program.buckets.map(bucket => <tr key={bucket.id}><th scope="row" className="budget-indent">{bucket.name}</th>{amounts(bucketCost(bucket), byBucket.get(bucket.id) ?? 0)}</tr>)}
            </Fragment>)}
            <tr><th scope="row">Unassigned expenses</th><td>—</td><td>{money(unassigned)}</td><td>—</td></tr>
          </tbody>
        </table>
      </div>
      <p>{money(budget.limit_cents - allocated(budget.plan))} of the spending limit is unallocated.</p>
    </>
  );
}

function BudgetReport({ clubName, budget, transactions, onBack }: {
  clubName: string;
  budget: Budget;
  transactions: FinanceTransaction[];
  onBack: () => void;
}) {
  const report = budget.report;
  const content = useRef<HTMLElement>(null);
  const expenses = budgetExpenses(budget, transactions);
  const totals = itemTotals(budget.plan, expenses);
  const spentByItem = new Map<string, number>();
  const spentByBucket = new Map<string, number>();
  for (const row of expenses) {
    if (row.item) spentByItem.set(row.item, (spentByItem.get(row.item) ?? 0) + row.cents);
    if (row.bucket) spentByBucket.set(row.bucket, (spentByBucket.get(row.bucket) ?? 0) + row.cents);
  }
  const archived = report && budget.closed_at
    ? `Archived ${new Date(budget.closed_at).toLocaleDateString()}${report.closed_by ? ` by ${report.closed_by}` : ""}`
    : undefined;

  function download() {
    if (!content.current) return;
    downloadFinanceReport(content.current, {
      clubName,
      name: budget.name,
      period: `${budget.start_date} – ${budget.end_date}`,
      archived,
      limit: budget.limit_cents,
      spent: totalSpent(expenses),
      unallocated: budget.limit_cents - allocated(budget.plan),
      programs: budget.plan.map(program => ({
        name: program.name,
        planned: program.buckets.reduce((total, bucket) => total + bucketCost(bucket), 0),
        spent: program.buckets.reduce((total, bucket) => total + (spentByBucket.get(bucket.id) ?? 0), 0),
      })),
    });
  }
  return (
    <>
      <div className="finance-heading budget-report-tools">
        <button type="button" onClick={onBack}>← Budgets</button>
        <div className="finance-actions">
          <button type="button" onClick={() => window.print()}>Print</button>
          <button className="finance-primary" type="button" onClick={download}>Download PDF</button>
        </div>
      </div>
      <article className="finance-panel budget-print-report" ref={content}>
        <h2>{clubName} · {budget.name}</h2>
        <p>{budget.start_date} – {budget.end_date}</p>
        {report && <p>Archived {budget.closed_at ? new Date(budget.closed_at).toLocaleDateString() : ""}{report.closed_by ? ` by ${report.closed_by}` : ""}</p>}
        <BudgetBreakdown budget={budget} expenses={expenses} />
        {totals.length > 0 && (
          <div className="finance-table-wrap"><table>
            <caption>Item totals across buckets</caption>
            <thead><tr><th scope="col">Item</th><th scope="col">Total planned</th><th scope="col">Assigned spending</th></tr></thead>
            <tbody>{totals.map(item => <tr key={item.name}><th scope="row">{item.name}</th><td>{money(item.planned)}</td><td>{money(item.spent)}</td></tr>)}</tbody>
          </table></div>
        )}
        {budget.plan.flatMap(program => program.buckets.filter(bucket => bucket.items.length > 0).map(bucket => (
          <div className="finance-table-wrap" key={bucket.id}><table>
            <caption>{program.name} · {bucket.name}</caption>
            <thead><tr><th scope="col">Item</th><th scope="col">Qty</th><th scope="col">Unit cost</th><th scope="col">Planned total</th><th scope="col">Assigned spending</th></tr></thead>
            <tbody>{bucket.items.map(item => <tr key={item.id}><th scope="row">{item.name}</th><td>{item.quantity}</td><td>{money(item.unit_cents)}</td><td>{money(itemCost(item))}</td><td>{money(spentByItem.get(item.id) ?? 0)}</td></tr>)}</tbody>
          </table></div>
        )))}
        {report && <><section><h3>Club officers at close</h3>{report.officers.length
          ? <ul>{report.officers.map((officer, index) => <li key={index}>{officer.name} · {officer.role}</li>)}</ul>
          : <p>No officers recorded.</p>}</section>
        <section><h3>Members at close · {report.members.length}</h3>{report.members.length
          ? <ul>{report.members.map((member, index) => <li key={index}>{member}</li>)}</ul>
          : <p>No members recorded.</p>}</section></>}
      </article>
    </>
  );
}

export default function FinanceBudgets({ org, clubName, budgets, transactions, canEdit, legacy, onSaved }: {
  org: string; clubName: string; budgets: Budget[]; transactions: FinanceTransaction[]; canEdit: boolean;
  legacy?: { cents: number; startDate: string; endDate: string }; onSaved: (budget: Budget) => void;
}) {
  const [editor, setEditor] = useState<{ initial?: BudgetPlan; record?: Budget }>();
  const [selectedReport, setSelectedReport] = useState<string>();
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState("");
  const current = budgets.find(budget => budget.status === "active");
  const report = budgets.find(budget => budget.id === selectedReport);
  const history = budgets.filter(budget => budget.status === "archived");
  const drafts = budgets.filter(budget => budget.status === "draft");

  if (report) return <BudgetReport clubName={clubName} budget={report} transactions={transactions} onBack={() => setSelectedReport(undefined)} />;
  if (editor && canEdit) return <BudgetEditor initial={editor.initial} record={editor.record} onCancel={() => setEditor(undefined)} onSave={async (plan, activate) => {
    const saved = await saveBudget(org, plan, editor.record, activate);
    onSaved(saved);
    setEditor(undefined);
  }} />;

  async function closeCurrent(budget: Budget) {
    if (closing || !window.confirm(`Close ${budget.name} and archive its totals and roster?`)) return;
    setClosing(true);
    setError("");
    try {
      const closed = await closeBudget(org, budget);
      onSaved(closed);
      setSelectedReport(closed.id);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to close budget."); }
    finally { setClosing(false); }
  }
  return (
    <div className="budget-list">
      <div className="finance-heading"><h2>Budgets</h2>{canEdit && <button type="button" className="finance-primary" onClick={() => setEditor({})}>New budget</button>}</div>
      <section className="finance-panel">
        <div className="finance-heading">
          <h3>Current Budget</h3>
          {current && <div className="finance-actions">
            <button type="button" onClick={() => setSelectedReport(current.id)}>View report</button>
            {canEdit && <>
            <button type="button" disabled={closing} onClick={() => setEditor({ initial: current, record: current })}>Edit budget</button>
            {current.end_date < today() && <button type="button" disabled={closing} onClick={() => void closeCurrent(current)}>{closing ? "Closing…" : "Close budget"}</button>}
            </>}
          </div>}
        </div>
        {error && <p role="alert">{error}</p>}
        {current ? <><h3>{current.name}</h3><p>{current.start_date} – {current.end_date}</p><BudgetBreakdown budget={current} expenses={budgetExpenses(current, transactions)} /></>
          : <p>No active fiscal budget.</p>}
        {legacy && !current && canEdit && <button type="button" onClick={() => setEditor({ initial: {
          name: "Club spending budget", start_date: legacy.startDate, end_date: legacy.endDate, limit_cents: legacy.cents, plan: [],
        } })}>Use existing spending budget</button>}
      </section>
      {drafts.length > 0 && <section className="finance-panel">
        <h3>Draft budgets</h3>
        <ul>{drafts.map(budget => <li key={budget.id}>{budget.name} {canEdit && <button type="button" onClick={() => setEditor({ initial: budget, record: budget })}>Edit draft</button>}</li>)}</ul>
      </section>}
      <section className="finance-panel">
        <h3>Historical Budgets</h3>
        {history.length ? <div className="finance-table-wrap"><table>
          <thead><tr><th scope="col">Name</th>{canEdit && <th scope="col">Actions</th>}</tr></thead>
          <tbody>{history.map(budget => <tr key={budget.id}>
            <td><button className="budget-report-link" type="button" onClick={() => setSelectedReport(budget.id)}>{budget.name}</button></td>
            {canEdit && <td><button type="button" onClick={() => setEditor({ initial: copyBudget(budget) })}>Copy</button></td>}
          </tr>)}</tbody>
        </table></div> : <p>Closed budgets will appear here.</p>}
      </section>
    </div>
  );
}
