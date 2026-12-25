"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DollarSign,
  Pencil,
  Plus,
  Receipt,
  Search,
  Tag,
  Trash2,
} from "lucide-react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { BranchFilter } from "@/components/common/BranchFilter";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { StatCard } from "@/components/ui/StatCard";
import { EXPENSE_CATEGORIES as expenseCategories, type ExpenseCategory } from "@/lib/expense-categories";
import { useBranches } from "@/lib/use-branches";
import { formatDateTime, formatTaka, getRuntimeSiteSettings, shopDateKey } from "@/lib/utils";


type ExpenseItem = {
  id: string;
  title: string;
  amount: string;
  category: ExpenseCategory;
  note: string | null;
  expense_date: string;
  created_at: string;
  created_by_name: string | null;
  branch_name: string | null;
};

type CategorySummaryItem = {
  category: ExpenseCategory;
  expense_count: number;
  total_amount: number;
};

type ExpensesResponse = {
  expenses: ExpenseItem[];
  summary: {
    expense_count: number;
    total_amount: number;
    current_month_expense_count: number;
    current_month_total_amount: number;
    current_month_top_category: ExpenseCategory | null;
    current_month_top_category_total_amount: number;
  };
  categories: CategorySummaryItem[];
};

type ApiSuccess<T> = {
  success: true;
  data: T;
};

type ApiErrorPayload = {
  success: false;
  message?: string;
};

function normalizeDateInput(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  if (value.length >= 10) return value.slice(0, 10);
  return shopDateKey();
}

function getCurrentMonthRange() {
  const [year, month] = shopDateKey().split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);

  return { from: `${lastDay.slice(0, 8)}01`, to: lastDay };
}

async function fetchExpenses(filters: {
  search: string;
  category: string;
  fromDate: string;
  toDate: string;
  branchId: string;
}) {
  const params = new URLSearchParams({ branchId: filters.branchId });
  if (filters.search.trim()) params.set("q", filters.search.trim());
  if (filters.category) params.set("category", filters.category);
  if (filters.fromDate) params.set("from", filters.fromDate);
  if (filters.toDate) params.set("to", filters.toDate);

  const res = await fetch(`/api/expenses?${params}`, { cache: "no-store" });
  const payload = (await res.json()) as ApiSuccess<ExpensesResponse> | ApiErrorPayload;
  if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to load expenses");
  return payload.data;
}

export default function ExpensesPage() {
  const t = useT();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [branchId, setBranchId] = useState("all");
  const { branches } = useBranches();

  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [expenseCategory, setExpenseCategory] = useState<ExpenseCategory>(expenseCategories[0]);
  const [expenseDate, setExpenseDate] = useState(shopDateKey());
  const [note, setNote] = useState("");
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editExpenseCategory, setEditExpenseCategory] = useState<ExpenseCategory>(expenseCategories[0]);
  const [editExpenseDate, setEditExpenseDate] = useState(shopDateKey());
  const [editNote, setEditNote] = useState("");

  const { data, isLoading, isError } = useQuery({
    queryKey: ["expenses-module", search, category, fromDate, toDate, branchId],
    queryFn: () => fetchExpenses({ search, category, fromDate, toDate, branchId }),
  });

  const addExpenseMutation = useMutation({
    mutationFn: async () => {
      const parsedAmount = Number(amount);
      if (!title.trim()) throw new Error("Expense title is required");
      if (!parsedAmount || parsedAmount <= 0) throw new Error("Enter a valid amount");

      const res = await fetch("/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          amount: parsedAmount,
          category: expenseCategory,
          note: note.trim() || null,
          expense_date: expenseDate,
        }),
      });

      const payload = (await res.json()) as ApiSuccess<{ expense: ExpenseItem }> | ApiErrorPayload;
      if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to add expense");
    },
    onSuccess: async () => {
      toast.success(t("Expense recorded successfully"));
      setTitle("");
      setAmount("");
      setNote("");
      setExpenseDate(shopDateKey());
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["expenses-module"] }),
        queryClient.invalidateQueries({ queryKey: ["reports-overview"] }),
      ]);
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  const updateExpenseMutation = useMutation({
    mutationFn: async () => {
      if (!editingExpenseId) throw new Error("No expense selected for edit");
      const parsedAmount = Number(editAmount);
      if (!editTitle.trim()) throw new Error("Expense title is required");
      if (!parsedAmount || parsedAmount <= 0) throw new Error("Enter a valid amount");

      const res = await fetch(`/api/expenses/${editingExpenseId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editTitle.trim(),
          amount: parsedAmount,
          category: editExpenseCategory,
          note: editNote.trim() || null,
          expense_date: editExpenseDate,
        }),
      });

      const payload = (await res.json()) as ApiSuccess<{ expense: ExpenseItem }> | ApiErrorPayload;
      if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to update expense");
    },
    onSuccess: async () => {
      toast.success(t("Expense updated"));
      closeEditModal();
      await queryClient.invalidateQueries({ queryKey: ["expenses-module"] });
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  const deleteExpenseMutation = useMutation({
    mutationFn: async (expenseId: string) => {
      const res = await fetch(`/api/expenses/${expenseId}`, { method: "DELETE" });
      const payload = (await res.json()) as ApiSuccess<unknown> | ApiErrorPayload;
      if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to delete expense");
    },
    onSuccess: async () => {
      toast.success(t("Expense entry deleted"));
      await queryClient.invalidateQueries({ queryKey: ["expenses-module"] });
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  function confirmAndDeleteExpense(expense: ExpenseItem) {
    if (!window.confirm(t("Delete expense \"{title}\"?", { title: expense.title }))) return;
    deleteExpenseMutation.mutate(expense.id);
  }

  function startEditingExpense(expense: ExpenseItem) {
    setEditingExpenseId(expense.id);
    setEditTitle(expense.title);
    setEditAmount(String(expense.amount));
    setEditExpenseCategory(expense.category);
    setEditExpenseDate(normalizeDateInput(expense.expense_date));
    setEditNote(expense.note ?? "");
    setIsEditModalOpen(true);
  }

  function closeEditModal() {
    setIsEditModalOpen(false);
    setEditingExpenseId(null);
  }

  function applyCurrentMonthFilter() {
    const range = getCurrentMonthRange();
    setSearch("");
    setCategory("");
    setFromDate(range.from);
    setToDate(range.to);
  }

  const expenses = data?.expenses ?? [];
  const summary = data?.summary ?? {
    expense_count: 0,
    total_amount: 0,
    current_month_expense_count: 0,
    current_month_total_amount: 0,
    current_month_top_category: null,
    current_month_top_category_total_amount: 0,
  };

  return (
    <div className="space-y-6">
      {/* Top Stat Cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <div onClick={applyCurrentMonthFilter} className="cursor-pointer">
          <StatCard
            title={t("Monthly Expense Entries")}
            value={String(summary.current_month_expense_count)}
            accent="slate"
            icon={<Receipt size={15} />}
            hint={t("Recorded bills this month")}
          />
        </div>
        <div onClick={applyCurrentMonthFilter} className="cursor-pointer">
          <StatCard
            title={t("Monthly Total Spent")}
            value={formatTaka(summary.current_month_total_amount)}
            accent="red"
            icon={<DollarSign size={15} />}
            hint={t("Total operational expenses")}
          />
        </div>
        <div onClick={applyCurrentMonthFilter} className="cursor-pointer">
          <StatCard
            title={t("Top Spend Category")}
            value={summary.current_month_top_category
                ? `${t(summary.current_month_top_category)} (${formatTaka(summary.current_month_top_category_total_amount)})`
                : "N/A"}
            accent="orange"
            icon={<Tag size={15} />}
            hint={t("Highest expense category")}
          />
        </div>
      </div>

      {/* Quick Add Expense Card */}
      <Card className="p-4">
        <div className="border-b border-slate-100 pb-3">
          <h3 className="text-sm font-semibold tracking-tight text-slate-900">
            {t("Record New Operational Expense")}
          </h3>
          <p className="text-xs text-slate-500">
            {t("Rent, electricity, salaries and other shop costs. Payments to suppliers belong on the Suppliers page")}
          </p>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-12">
          <div className="xl:col-span-4">
            <label htmlFor="expenses-expense-title" className="block text-xs font-medium text-slate-700">{t("Expense Title *")}</label>
            <input
              id="expenses-expense-title"
              type="text"
              placeholder={t("e.g. Shop monthly rent")}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            />
          </div>

          <div className="xl:col-span-2">
            <label htmlFor="expenses-amount-currency-symbol" className="block text-xs font-medium text-slate-700">{t("Amount ({currencySymbol}) *", { currencySymbol: getRuntimeSiteSettings().currency_symbol })}</label>
            <input
              id="expenses-amount-currency-symbol"
              type="number"
              min="0.01"
              step="0.01"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 font-bold focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10 tabular-nums"
            />
          </div>

          <div className="xl:col-span-2">
            <label htmlFor="expenses-category" className="block text-xs font-medium text-slate-700">{t("Category *")}</label>
            <select
              id="expenses-category"
              value={expenseCategory}
              onChange={(e) => setExpenseCategory(e.target.value as ExpenseCategory)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-700 focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            >
              {expenseCategories.map((c) => (
                <option key={c} value={c}>
                  {t(c)}
                </option>
              ))}
            </select>
          </div>

          <div className="xl:col-span-2">
            <label htmlFor="expenses-expense-date" className="block text-xs font-medium text-slate-700">{t("Expense Date *")}</label>
            <input
              id="expenses-expense-date"
              type="date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-700 focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            />
          </div>

          <div className="xl:col-span-2 flex items-end">
            <Button
              onClick={() => addExpenseMutation.mutate()}
              disabled={addExpenseMutation.isPending || !title || !amount}
              isLoading={addExpenseMutation.isPending}
              size="sm"
              className="h-9 w-full bg-primary hover:bg-primary-hover text-white font-semibold shadow-xs"
            >
              <Plus size={14} />
              {t("Save Expense")}
            </Button>
          </div>
        </div>
      </Card>

      {/* Expense Ledger Table */}
      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold tracking-tight text-slate-900">
              {t("Expense History Ledger")}
            </h3>
            <span className="text-xs text-slate-500 font-medium">
              {t("Total Recorded:")} <strong className="text-rose-600">{formatTaka(summary.total_amount)}</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                placeholder={t("Search by title or note...")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 pl-8 pr-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
              />
            </div>

            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-9 rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              <option value="">{t("All Categories")}</option>
              {expenseCategories.map((c) => (
                <option key={c} value={c}>
                  {t(c)}
                </option>
              ))}
            </select>

            <BranchFilter value={branchId} onChange={setBranchId} />

            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-9 rounded-lg border border-slate-200/90 bg-slate-50/60 px-2 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
            />
            <span className="text-xs text-slate-400">{t("to")}</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-9 rounded-lg border border-slate-200/90 bg-slate-50/60 px-2 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full text-xs">
            <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
              <tr>
                <th className="p-3 text-left">{t("Expense Title")}</th>
                <th className="p-3 text-left">{t("Category")}</th>
                <th className="p-3 text-right">{t("Amount")}</th>
                <th className="p-3 text-left">{t("Recorded By")}</th>
                <th className="p-3 text-right">{t("Date")}</th>
                <th className="p-3 text-right">{t("Actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    {t("Loading expenses...")}
                  </td>
                </tr>
              ) : expenses.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    {isError ? t("Could not load the expenses. Try again.") : t("No expense records found for current filters.")}
                  </td>
                </tr>
              ) : (
                expenses.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="p-3">
                      <p className="font-semibold text-slate-900">{item.title}</p>
                      {item.note ? <p className="text-[10px] text-slate-400">{item.note}</p> : null}
                    </td>
                    <td className="p-3">
                      <Badge variant="purple" size="sm">
                        {t(item.category)}
                      </Badge>
                    </td>
                    <td className="p-3 text-right font-bold text-rose-600 tabular-nums">
                      {formatTaka(item.amount)}
                    </td>
                    <td className="p-3 text-slate-500">
                      {item.created_by_name || t("System")}
                      {branches.length > 1 ? <span className="block text-[11px]">{item.branch_name}</span> : null}
                    </td>
                    <td className="p-3 text-right text-slate-400 tabular-nums text-[11px]">
                      {formatDateTime(item.created_at)}
                    </td>
                    <td className="p-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEditingExpense(item)}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                          title={t("Edit expense")}
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => confirmAndDeleteExpense(item)}
                          disabled={deleteExpenseMutation.isPending}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors disabled:opacity-50"
                          title={t("Delete expense")}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Edit Modal */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={closeEditModal}
        title={t("Edit Expense Record")}
        maxWidth="md"
      >
        <div className="p-5 space-y-4">
          <div>
            <label htmlFor="expenses-expense-title-2" className="block text-xs font-medium text-slate-700">{t("Expense Title *")}</label>
            <input
              id="expenses-expense-title-2"
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="expenses-amount-currency-symbol-2" className="block text-xs font-medium text-slate-700">{t("Amount ({currencySymbol}) *", { currencySymbol: getRuntimeSiteSettings().currency_symbol })}</label>
              <input
                id="expenses-amount-currency-symbol-2"
                type="number"
                min="0.01"
                step="0.01"
                value={editAmount}
                onChange={(e) => setEditAmount(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 font-bold focus:border-slate-900 focus:outline-none tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="expenses-category-2" className="block text-xs font-medium text-slate-700">{t("Category *")}</label>
              <select
                id="expenses-category-2"
                value={editExpenseCategory}
                onChange={(e) => setEditExpenseCategory(e.target.value as ExpenseCategory)}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
              >
                {expenseCategories.map((c) => (
                  <option key={c} value={c}>
                    {t(c)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="expenses-expense-date-2" className="block text-xs font-medium text-slate-700">{t("Expense Date")}</label>
            <input
              id="expenses-expense-date-2"
              type="date"
              value={editExpenseDate}
              onChange={(e) => setEditExpenseDate(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="expenses-note" className="block text-xs font-medium text-slate-700">{t("Note")}</label>
            <input
              id="expenses-note"
              type="text"
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
              placeholder={t("Optional notes")}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button
              variant="secondary"
              size="sm"
              onClick={closeEditModal}
              disabled={updateExpenseMutation.isPending}
            >
              {t("Cancel")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              className="bg-primary hover:bg-primary-hover text-white"
              onClick={() => updateExpenseMutation.mutate()}
              disabled={updateExpenseMutation.isPending}
              isLoading={updateExpenseMutation.isPending}
            >
              {t("Save Changes")}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
