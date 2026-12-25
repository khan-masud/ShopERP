export const PAYMENT_METHODS = ["cash", "bkash", "nagad", "rocket", "card", "bank"] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  bkash: "bKash",
  nagad: "Nagad",
  rocket: "Rocket",
  card: "Card",
  bank: "Bank transfer",
};

export function paymentMethodLabel(method: string) {
  return PAYMENT_METHOD_LABELS[method as PaymentMethod] ?? method;
}
