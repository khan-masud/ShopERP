"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { barcodeSvg, canBeBarcode } from "@/lib/barcode";
import { escapeHtml, printHtml } from "@/lib/html";
import { formatTaka, getRuntimeSiteSettings } from "@/lib/utils";

type LabelProduct = { name: string; sku: string; sell_price: string };

const MAX_LABELS = 200;

function buildLabelsHtml(product: LabelProduct, count: number) {
  const label = `<div class="label">
    <p class="name">${escapeHtml(product.name)}</p>
    ${barcodeSvg(product.sku)}
    <p class="code">${escapeHtml(product.sku)}</p>
    <p class="price">${escapeHtml(formatTaka(product.sell_price))}</p>
  </div>`;

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(getRuntimeSiteSettings().site_name)} labels</title>
    <style>
      @page { margin: 5mm; }
      body { margin: 0; font-family: "Noto Sans Bengali", "Nirmala UI", Arial, sans-serif; display: flex; flex-wrap: wrap; gap: 2mm; }
      .label { box-sizing: border-box; width: 50mm; height: 30mm; padding: 2mm; text-align: center; overflow: hidden; break-inside: avoid; }
      p { margin: 0; font-size: 8pt; line-height: 1.25; }
      .name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .code { font-family: monospace; }
      .price { font-weight: 700; font-size: 10pt; }
      svg { width: 100%; height: 11mm; margin: 1mm 0; }
    </style>
  </head>
  <body>${label.repeat(count)}</body>
</html>`;
}

export function BarcodeLabels({ product, onClose }: { product: LabelProduct; onClose: () => void }) {
  const t = useT();
  const [count, setCount] = useState("10");
  const labels = Number(count);
  const isValid = Number.isInteger(labels) && labels >= 1 && labels <= MAX_LABELS;
  const canPrint = canBeBarcode(product.sku);

  return (
    <Modal isOpen onClose={onClose} title={t("Print barcode labels")} maxWidth="sm">
      <form
        className="space-y-4 p-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!printHtml(buildLabelsHtml(product, labels))) {
            toast.error(t("This browser cannot print the labels"));
          }
        }}
      >
        <p className="text-xs text-slate-600">
          {t("{name} ({sku}). Each label is 50 × 30 mm.", { name: product.name, sku: product.sku })}
        </p>
        {canPrint ? (
          <Input
            label={t("Number of labels")}
            type="number"
            min={1}
            max={MAX_LABELS}
            value={count}
            onChange={(event) => setCount(event.target.value)}
          />
        ) : (
          <p className="text-xs text-rose-600">
            {t("A barcode can hold only English letters, digits and signs. Change the SKU first.")}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            {t("Close")}
          </Button>
          <Button type="submit" size="sm" disabled={!canPrint || !isValid}>
            {t("Print")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
