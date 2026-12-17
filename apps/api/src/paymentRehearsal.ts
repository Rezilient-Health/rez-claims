import { randomUUID } from 'node:crypto';
import type { TestPayment, Operator } from '@rez-claims/contracts';
import { mockBank, type stripeSandbox } from '@rez-claims/integrations';
import { submitReserved } from '@rez-claims/domain';

export function paymentRehearsal(provider?: ReturnType<typeof stripeSandbox>, now = Date.now) {
  let mock: Awaited<ReturnType<typeof mockBank>> | undefined;
  let busy = false,
    expires = 0;
  const state: TestPayment = {
    mode: provider ? 'stripe' : 'local',
    recipient: provider?.recipient ?? 'Rezilient · demo account',
    amount: 100,
    state: 'idle',
    reference: provider?.reference ?? null,
    confirmation: null,
    receipt: null,
  };
  function update(status: TestPayment['state'], receipt: string | null = null) {
    state.state = status;
    state.confirmation = status === 'ready' ? randomUUID() : null;
    state.receipt = receipt;
    return { ...state };
  }
  return {
    close() {
      mock?.close();
    },
    async run(role: Operator, action: string, confirmation?: string) {
      if (role !== 'finance' && role !== 'sandbox') return null;
      if (action === 'status') return { ...state, confirmation: null };
      if (busy || (provider && role !== 'finance')) return null;
      if (
        (action === 'confirm' || action === 'cancel') &&
        (!confirmation || confirmation !== state.confirmation)
      )
        return null;
      if (action === 'cancel') return update('idle');
      if (action !== 'check' && action !== 'confirm' && action !== 'reset') return null;
      if (action === 'reset') {
        if (provider || state.state !== 'accepted') return null;
        mock?.close();
        mock = undefined;
        state.reference = null;
        return update('idle');
      }
      busy = true;
      try {
        if (!provider && !mock) mock = await mockBank();
        const bank = provider?.bank ?? mock!.client;
        state.reference ??= randomUUID();
        const payment = { clientReference: state.reference, amountCents: 100 };
        if (action === 'check') {
          const existing = await bank.lookup(payment);
          if (existing?.state === 'ACCEPTED') return update('accepted', existing.bankReference);
          if (existing || state.state === 'unknown' || state.state === 'accepted')
            return update('unknown');
          if ((await bank.availableCents()) < 100) return update('shortfall');
          expires = now() + 120000;
          return update('ready');
        }
        if (now() >= expires) return update('expired');
        update('unknown');
        const result = await submitReserved(bank, payment);
        const proof = await bank.lookup(payment);
        if (
          result.state !== 'ACCEPTED' ||
          proof?.state !== 'ACCEPTED' ||
          proof.bankReference !== result.bankReference
        )
          return update('unknown');
        return update('accepted', proof.bankReference);
      } catch (error) {
        if (error instanceof Error && error.message === 'AWAITING_FUNDS')
          return update('shortfall');
        return update(
          state.state === 'unknown' || state.state === 'accepted' ? 'unknown' : 'unavailable',
        );
      } finally {
        busy = false;
      }
    },
  };
}
