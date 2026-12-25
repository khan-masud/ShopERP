export const LOYALTY_SPEND_PER_POINT = 50;

export function loyaltyPointsFor(total: number) {
  return Math.floor(total / LOYALTY_SPEND_PER_POINT);
}
