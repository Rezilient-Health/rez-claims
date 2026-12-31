import type { ClaimRoute } from './bank.js';

export type PaymentCapability =
  | 'merchantCharges' | 'claimPayouts' | 'funding' | 'lookup' | 'settlement'
  | 'returns' | 'events' | 'accounting' | 'reporting';

// Server-side registration only. A connection ID identifies one immutable
// sandbox endpoint and credential scope. Changing either requires a new ID.
export interface SandboxConnection {
  readonly id: string;
  readonly account: string;
  readonly capabilities: readonly PaymentCapability[];
  readonly adapter: ClaimRoute;
  readonly enabled: () => boolean;
}

export class PaymentRoutes {
  readonly kind = 'sandbox-payment-routes';
  readonly #connections = new Map<string, SandboxConnection>();
  constructor(
    entries: readonly SandboxConnection[],
    private readonly selected: (account: string) => string | undefined,
  ) {
    for (const entry of entries) {
      if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(entry.id) ||
          !entry.account || this.#connections.has(entry.id) ||
          (entry.adapter.kind !== 'loopback-claims-bank' && entry.adapter.kind !== 'stripe-connect-test')) throw Error('INVALID_TEST_BANK');
      this.#connections.set(entry.id, Object.freeze({
        ...entry, capabilities: Object.freeze([...entry.capabilities]),
      }));
    }
  }

  reserve(account: string) {
    const id = this.selected(account);
    if (!id) throw Error('BANK_MISMATCH');
    this.resolve(account, id, 'payout');
    return id;
  }

  resolve(account: string, id: string | null, operation: 'payout' | 'lookup' | 'settlement' | 'returns'): ClaimRoute {
    const connection = id && this.#connections.get(id);
    if (!connection || connection.account !== account) throw Error('BANK_MISMATCH');
    const { adapter, enabled, capabilities } = connection;
    function check(capability: PaymentCapability) {
      if (enabled() !== true || !capabilities.includes(capability)) throw Error('BANK_MISMATCH');
    }
    function ready() {
      check('lookup');
      if (operation === 'payout') {
        check('claimPayouts');
        check('funding');
        check('settlement');
        if (adapter.kind !== 'stripe-connect-test') check('returns');
      } else check(operation);
    }
    ready();
    return Object.freeze({
      kind: adapter.kind,
      async availableCents() {
        if (operation !== 'payout') throw Error('BANK_MISMATCH');
        ready();
        return adapter.availableCents();
      },
      async sendLeg(payment, approval) {
        if (operation !== 'payout' || !adapter.sendLeg) throw Error('BANK_MISMATCH');
        ready();
        return adapter.sendLeg(payment,approval);
      },
      async submit(payment) {
        if (operation !== 'payout') throw Error('BANK_MISMATCH');
        ready();
        return adapter.submit(payment);
      },
      async lookup(payment) {
        ready();
        return adapter.lookup(payment);
      },
    } satisfies ClaimRoute);
  }
}
