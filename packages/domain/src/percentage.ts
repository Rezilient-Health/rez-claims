// Half-up rounding once per service, including fractional cents.
export function percentageCents(billed: number, basisPoints: number) {
  return (BigInt(billed) * BigInt(basisPoints) + 5000n) / 10000n;
}
