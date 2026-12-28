// Only the authenticated API may invoke mutations. A guide receives the redacted view.
export interface SellerAdapter {
  inspect(account: string): Promise<{ ready: boolean; payouts: boolean }>;
  bank(account: string): Promise<'linked' | 'missing' | 'unknown'>;
  create(): Promise<string>;
  onboard(account: string): Promise<string>;
  charge(
    account: string,
    order: { id: string; kind: 'payment' | 'decline' | 'dispute'; amount: number; fee: number },
  ): Promise<{ id: string; state: string }>;
  refund(account: string, intent: string): Promise<{ id: string; state: string }>;
  verify(
    raw: Buffer,
    signature: string,
    format: 'thin' | 'snapshot',
  ): { id: string; account: string; intent: string | null; type: string } | null;
}
