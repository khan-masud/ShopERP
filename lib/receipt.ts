import { escapeHtml } from "@/lib/html";
import type { Translate } from "@/lib/i18n/translate";
import { paymentMethodLabel } from "@/lib/payment-methods";
import type { VatMode } from "@/lib/pricing";
import { formatQuantity } from "@/lib/quantity";
import { formatDateTime, formatTaka, getRuntimeSiteSettings } from "@/lib/utils";

export type ReceiptData = {
  /** Null while the sale is only on this device. */
  saleId: number | null;
  /** The number on the slip of a sale that was made without a connection. */
  clientRef?: string | null;
  branchName?: string | null;
  date: string;
  customerName: string | null;
  customerPhone: string | null;
  cashier?: string | null;
  items: Array<{ name: string; unit?: string; quantity: number; price: number; total: number }>;
  subtotal: number;
  discount: number;
  vatPercent: number;
  vatMode: VatMode;
  vat: number;
  rounding: number;
  total: number;
  payments: Array<{ method: string; amount: number }>;
  paid: number;
  due: number;
  change: number;
  refunded?: number;
};

/** The totals in the order they are added up, for the screen and for paper. */
export function receiptTotals(receipt: ReceiptData, t: Translate) {
  const rows: Array<{ label: string; value: string; kind?: "total" | "due" | "change" }> = [
    { label: t("Subtotal"), value: formatTaka(receipt.subtotal) },
  ];

  if (receipt.discount > 0) {
    rows.push({ label: t("Discount"), value: `-${formatTaka(receipt.discount)}` });
  }
  if (receipt.vat > 0 && receipt.vatMode === "exclusive") {
    rows.push({ label: t("VAT {percent}%", { percent: receipt.vatPercent }), value: formatTaka(receipt.vat) });
  }
  if (receipt.rounding !== 0) {
    rows.push({ label: t("Rounding"), value: formatTaka(receipt.rounding) });
  }
  rows.push({ label: t("Grand Total"), value: formatTaka(receipt.total), kind: "total" });
  if (receipt.vat > 0 && receipt.vatMode === "inclusive") {
    rows.push({ label: t("Includes VAT {percent}%", { percent: receipt.vatPercent }), value: formatTaka(receipt.vat) });
  }
  if (receipt.refunded) {
    rows.push({ label: t("Already Refunded"), value: formatTaka(receipt.refunded) });
  }
  for (const payment of receipt.payments) {
    rows.push({ label: t("Paid ({method})", { method: t(paymentMethodLabel(payment.method)) }), value: formatTaka(payment.amount) });
  }
  if (receipt.payments.length !== 1) {
    rows.push({ label: t("Paid"), value: formatTaka(receipt.paid) });
  }
  if (receipt.due > 0) {
    rows.push({ label: t("Due"), value: formatTaka(receipt.due), kind: "due" });
  }
  if (receipt.change > 0) {
    rows.push({ label: t("Change"), value: formatTaka(receipt.change), kind: "change" });
  }

  return rows;
}

export const receiptNumber = (receipt: ReceiptData) =>
  receipt.saleId === null ? (receipt.clientRef ?? "") : `#${receipt.saleId}`;

export function buildReceiptHtml(receipt: ReceiptData, t: Translate) {
  const shop = getRuntimeSiteSettings();
  const line = (text: string | null) => (text ? `<p>${escapeHtml(text)}</p>` : "");
  const meta = [
    [t("Invoice"), receiptNumber(receipt)],
    [t("Date"), formatDateTime(receipt.date)],
    [t("Customer"), receipt.customerName || t("Walk-in Customer")],
    ...(receipt.customerPhone ? [[t("Phone"), receipt.customerPhone]] : []),
    ...(receipt.cashier ? [[t("Served by"), receipt.cashier]] : []),
  ];

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(shop.site_name)} ${escapeHtml(t("Sale"))} ${escapeHtml(receiptNumber(receipt))}</title>
    <style>
      @page { margin: 4mm; }
      body { font-family: "Noto Sans Bengali", "Nirmala UI", "Segoe UI", Roboto, sans-serif; color: #000; max-width: 380px; margin: 0 auto; font-size: 12px; }
      header, footer { text-align: center; }
      header { margin-bottom: 12px; border-bottom: 1px dashed #000; padding-bottom: 8px; }
      header img { max-height: 48px; max-width: 160px; }
      h1 { margin: 0 0 4px; font-size: 18px; }
      p { margin: 2px 0; font-size: 11px; }
      .row { display: flex; justify-content: space-between; gap: 8px; margin: 3px 0; font-size: 11px; }
      .total { font-weight: 700; font-size: 13px; border-top: 1px solid #000; padding-top: 4px; }
      .due, .change { font-weight: 700; }
      table { width: 100%; border-collapse: collapse; margin: 10px 0; }
      th, td { border-bottom: 1px solid #ccc; padding: 5px 2px; font-size: 11px; text-align: right; }
      th:first-child, td:first-child { text-align: left; }
      footer { margin-top: 14px; border-top: 1px dashed #000; padding-top: 8px; white-space: pre-line; }
    </style>
  </head>
  <body>
    <header>
      ${shop.logo_url ? `<img src="${escapeHtml(new URL(shop.logo_url, window.location.origin).href)}" alt="" />` : ""}
      <h1>${escapeHtml(shop.site_name)}</h1>
      ${line(receipt.branchName ?? null)}
      ${line(shop.address)}
      ${line(shop.phone_number)}
    </header>
    ${meta.map(([label, value]) => `<div class="row"><span>${escapeHtml(label)}</span><span>${escapeHtml(value)}</span></div>`).join("")}
    <table>
      <thead><tr>${["Item", "Qty", "Rate", "Total"].map((name) => `<th>${escapeHtml(t(name))}</th>`).join("")}</tr></thead>
      <tbody>
        ${receipt.items
          .map(
            (item) =>
              `<tr><td>${escapeHtml(item.name)}</td><td>${escapeHtml(formatQuantity(item.quantity, item.unit))}</td><td>${escapeHtml(formatTaka(item.price))}</td><td>${escapeHtml(formatTaka(item.total))}</td></tr>`,
          )
          .join("")}
      </tbody>
    </table>
    ${receiptTotals(receipt, t)
      .map(
        (row) =>
          `<div class="row ${row.kind ?? ""}"><span>${escapeHtml(row.label)}</span><span>${escapeHtml(row.value)}</span></div>`,
      )
      .join("")}
    <footer>${escapeHtml(shop.receipt_footer || t("Thank you for your business."))}</footer>
  </body>
</html>`;
}
