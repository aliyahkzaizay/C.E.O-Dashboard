import { useRef, useState, type FormEvent } from "react";
import { allocated, bucketCost, itemCost, type Budget, type BudgetBucket, type BudgetPlan, type BudgetProgram } from "../lib/budgets";
import { money } from "../lib/finance";

const blank = (): BudgetPlan => ({ name: "", start_date: "", end_date: "", limit_cents: 0, plan: [] });
const uuid = () => crypto.randomUUID();
const toCents = (value: string) => Math.round(Number(value) * 100);

export default function BudgetEditor({ initial, record, onCancel, onSave }: {
  initial?: BudgetPlan; record?: Budget; onCancel: () => void;
  onSave: (plan: BudgetPlan, activate: boolean) => Promise<void>;
}) {
  const [details, setDetails] = useState(initial ?? blank);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const active = record?.status === "active";
  const remaining = details.limit_cents - allocated(details.plan);

  function updateProgram(id: string, update: (program: BudgetProgram) => BudgetProgram) {
    setDetails(current => ({ ...current, plan: current.plan.map(program => program.id === id ? update(program) : program) }));
  }
  function updateBucket(programId: string, bucketId: string, update: (bucket: BudgetBucket) => BudgetBucket) {
    updateProgram(programId, program => ({ ...program, buckets: program.buckets.map(bucket => bucket.id === bucketId ? update(bucket) : bucket) }));
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const activate = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "activate";
    if (details.start_date > details.end_date || remaining < 0) {
      setError(remaining < 0 ? "Allocations exceed the spending limit." : "End date must be on or after the start date.");
      return;
    }
    submitting.current = true;
    setSaving(true);
    setError("");
    try { await onSave(details, activate); }
    catch (err) { setError(err instanceof Error ? err.message : "Unable to save this budget."); }
    finally { setSaving(false); submitting.current = false; }
  }

  return (
    <section className="budget-editor" aria-labelledby="budget-editor-title">
      <button type="button" disabled={saving} onClick={onCancel}>← Budgets</button>
      <h2 id="budget-editor-title">{active ? "Edit current budget" : record ? "Edit budget draft" : "New budget"}</h2>
      <form onSubmit={submit} onInvalidCapture={event => {
        if (event.target instanceof HTMLElement) {
          const section = event.target.closest("details");
          if (section) section.open = true;
        }
      }}>
        <fieldset disabled={saving}>
          <section className="finance-panel">
            <h3>Fiscal year</h3>
            <div className="budget-period-fields">
              <label>Budget name<input required maxLength={120} value={details.name} onChange={e => setDetails({ ...details, name: e.target.value })} /></label>
              <label>Start date<input required type="date" value={details.start_date} onChange={e => setDetails({ ...details, start_date: e.target.value })} /></label>
              <label>End date<input required type="date" value={details.end_date} onChange={e => setDetails({ ...details, end_date: e.target.value })} /></label>
              <label>Spending limit ($)<input required type="number" min="0.01" max="9999999.99" step="0.01" defaultValue={details.limit_cents ? details.limit_cents / 100 : ""} onChange={e => setDetails({ ...details, limit_cents: toCents(e.target.value) })} /></label>
            </div>
          </section>
          <div className="finance-heading">
            <h3>Programs &amp; allocations</h3>
            <button type="button" onClick={() => setDetails(current => ({
              ...current, plan: [...current.plan, { id: uuid(), name: "", buckets: [] }],
            }))}>+ Add program</button>
          </div>
          {details.plan.map(program => (
            <section className="budget-program" key={program.id}>
              <div className="finance-heading">
                <label>Program name<input required maxLength={120} placeholder="e.g. Events" value={program.name} onChange={e => updateProgram(program.id, row => ({ ...row, name: e.target.value }))} /></label>
                <button type="button" onClick={() => updateProgram(program.id, row => ({
                  ...row, buckets: [...row.buckets, { id: uuid(), name: "", items: [] }],
                }))}>+ Add bucket</button>
              </div>
              {program.buckets.map(bucket => (
                <div className="budget-bucket" key={bucket.id}>
                  <div className="budget-bucket-heading">
                    <label>Bucket name<input required maxLength={120} placeholder="e.g. Activities Fair" value={bucket.name} onChange={e => updateBucket(program.id, bucket.id, row => ({ ...row, name: e.target.value }))} /></label>
                    <strong>{money(bucketCost(bucket))}</strong>
                  </div>
                  <details open={bucket.items.length === 0 ? true : undefined}>
                    <summary>Items ({bucket.items.length})</summary>
                    {bucket.items.map(item => (
                      <div className="budget-item" key={item.id}>
                        <label>Description<input required maxLength={120} value={item.name} onChange={e => updateBucket(program.id, bucket.id, row => ({
                          ...row, items: row.items.map(line => line.id === item.id ? { ...line, name: e.target.value } : line),
                        }))} /></label>
                        <label>Qty<input required type="number" min="1" max="999999" step="1" defaultValue={item.quantity} onChange={e => updateBucket(program.id, bucket.id, row => ({
                          ...row, items: row.items.map(line => line.id === item.id ? { ...line, quantity: Number(e.target.value) } : line),
                        }))} /></label>
                        <label>Unit cost ($)<input required type="number" min="0" max="9999999.99" step="0.01" defaultValue={item.unit_cents / 100} onChange={e => updateBucket(program.id, bucket.id, row => ({
                          ...row, items: row.items.map(line => line.id === item.id ? { ...line, unit_cents: toCents(e.target.value) } : line),
                        }))} /></label>
                        <strong>{money(itemCost(item))}</strong>
                        <button type="button" className="budget-delete-item" aria-label={`Delete ${item.name || "item"}`} onClick={() => updateBucket(program.id, bucket.id, row => ({
                          ...row, items: row.items.filter(line => line.id !== item.id),
                        }))}>Delete</button>
                      </div>
                    ))}
                    <button type="button" onClick={() => updateBucket(program.id, bucket.id, row => ({
                      ...row, items: [...row.items, { id: uuid(), name: "", quantity: 1, unit_cents: 0 }],
                    }))}>+ Add item</button>
                  </details>
                </div>
              ))}
            </section>
          ))}
          <div className="finance-panel budget-editor-footer">
            <div aria-live="polite">
              <p>Spending limit {money(details.limit_cents)} − Allocated {money(allocated(details.plan))}</p>
              <b className={remaining < 0 ? "budget-negative" : undefined}>{remaining < 0 ? "Over budget" : "Unallocated"} {money(Math.abs(remaining))}</b>
            </div>
            <div className="finance-actions">
              <button className="finance-primary" type="submit">{saving ? "Saving…" : active ? "Save changes" : "Save draft"}</button>
              {!active && <button type="submit" value="activate">Activate budget</button>}
            </div>
          </div>
          {error && <p role="alert">{error}</p>}
        </fieldset>
      </form>
    </section>
  );
}
