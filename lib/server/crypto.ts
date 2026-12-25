import { createHash } from "crypto";

export { roundMoney } from "@/lib/money";

export function sha256(input: string) {
  return createHash("sha256").update(input).digest("hex");
}
