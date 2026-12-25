import { PAYMENT_METHODS, paymentMethodLabel, type PaymentMethod } from "@/lib/payment-methods";

export function PaymentMethodSelect({
  id,
  value,
  onChange,
}: {
  id?: string;
  value: PaymentMethod;
  onChange: (method: PaymentMethod) => void;
}) {
  return (
    <select
      id={id}
      aria-label={id ? undefined : "Payment method"}
      value={value}
      onChange={(event) => onChange(event.target.value as PaymentMethod)}
      className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
    >
      {PAYMENT_METHODS.map((method) => (
        <option key={method} value={method}>
          {paymentMethodLabel(method)}
        </option>
      ))}
    </select>
  );
}
