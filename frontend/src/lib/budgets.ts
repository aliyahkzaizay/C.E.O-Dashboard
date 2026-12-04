import { getSupabase } from "./supabase";
import type { FinanceTransaction } from "./finance";

export type BudgetItem = { id: string; name: string; quantity: number; unit_cents: number };
export type BudgetBucket = { id: string; name: string; items: BudgetItem[] };
export type BudgetProgram = { id: string; name: string; buckets: BudgetBucket[] };
export type BudgetPlan = { name: string; start_date: string; end_date: string; limit_cents: number; plan: BudgetProgram[] };
export type BudgetExpense = { cents: number; bucket: string | null; item: string | null };
export type BudgetReport = {
  expenses: BudgetExpense[];
  members: string[];
  officers: { name: string; role: string }[];
  closed_by: string | null;
};
export type Budget = BudgetPlan & {
  id: string; revision: number; status: "draft" | "active" | "archived"; closed_at: string | null; report: BudgetReport | null;
};

export const itemCost = (item: BudgetItem) => item.quantity * item.unit_cents;
export const bucketCost = (bucket: BudgetBucket) => bucket.items.reduce((total, item) => total + itemCost(item), 0);
export const allocated = (plan: BudgetProgram[]) => plan.reduce((total, program) => total + program.buckets.reduce((sum, bucket) => sum + bucketCost(bucket), 0), 0);
export const totalSpent = (expenses: BudgetExpense[]) => expenses.reduce((total, expense) => total + expense.cents, 0);

export function budgetExpenses(budget: Budget, transactions: FinanceTransaction[]): BudgetExpense[] {
  if (budget.report) return budget.report.expenses;
  return transactions
    .filter(row => row.kind === "expense" && !row.voidedAt && row.date >= budget.start_date && row.date <= budget.end_date)
    .map(row => ({
      cents: row.cents,
      bucket: row.budgetId === budget.id ? row.budgetBucketId ?? null : null,
      item: row.budgetId === budget.id ? row.budgetItemId ?? null : null,
    }));
}

export function copyBudget(budget: Budget): BudgetPlan {
  return {
    name: `Copy of ${budget.name}`.slice(0, 120), start_date: "", end_date: "", limit_cents: budget.limit_cents,
    plan: budget.plan.map(program => ({
      ...program, id: crypto.randomUUID(),
      buckets: program.buckets.map(bucket => ({
        ...bucket, id: crypto.randomUUID(), items: bucket.items.map(item => ({ ...item, id: crypto.randomUUID() })),
      })),
    })),
  };
}

export function itemTotals(plan: BudgetProgram[], expenses: BudgetExpense[]) {
  const totals = new Map<string, { name: string; planned: number; spent: number }>();
  const itemSpending = new Map<string, number>();
  for (const { item, cents } of expenses) {
    if (item) itemSpending.set(item, (itemSpending.get(item) ?? 0) + cents);
  }
  for (const { buckets } of plan) {
    for (const { items } of buckets) {
      for (const item of items) {
        const key = item.name.trim().toLowerCase();
        const total = totals.get(key) ?? { name: item.name.trim(), planned: 0, spent: 0 };
        total.planned += itemCost(item);
        total.spent += itemSpending.get(item.id) ?? 0;
        totals.set(key, total);
      }
    }
  }
  return [...totals.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function listBudgets(org: string, signal: AbortSignal) {
  const client = getSupabase();
  const budgets: Budget[] = [];
  while (!signal.aborted) {
    const { data, error } = await client.from("finance_budgets").select("*").eq("organization_id", org)
      .order("end_date", { ascending: false }).order("id").range(budgets.length, budgets.length + 99).abortSignal(signal);
    if (error) throw new Error(error.code === "PGRST205" || error.code === "42P01"
      ? "Budgets require the latest Supabase migration." : "Unable to load fiscal budgets.");
    budgets.push(...(data as Budget[]));
    if (data.length < 100) return budgets;
  }
  throw new DOMException("Aborted", "AbortError");
}

export async function saveBudget(org: string, plan: BudgetPlan, previous?: Budget, activate = false) {
  const { data, error } = await getSupabase().rpc("save_finance_budget", {
    p_org: org, p_id: previous?.id ?? null, p_revision: previous?.revision ?? null, p_name: plan.name,
    p_start: plan.start_date, p_end: plan.end_date, p_limit: plan.limit_cents, p_plan: plan.plan, p_activate: activate,
  });
  if (error) throw new Error(error.message);
  return data as Budget;
}

export async function closeBudget(org: string, budget: Budget) {
  const { data, error } = await getSupabase().rpc("close_finance_budget", { p_org: org, p_id: budget.id, p_revision: budget.revision });
  if (error) throw new Error(error.message);
  return data as Budget;
}
