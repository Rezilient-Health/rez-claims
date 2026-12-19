import { accessSync, constants, mkdirSync, lstatSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { TestPayment, Operator } from '@rez-claims/contracts';
import { mockBank, type stripeSandbox } from '@rez-claims/integrations';
import { submitReserved } from '@rez-claims/domain';

export function paymentRehearsal(
  provider?: ReturnType<typeof stripeSandbox>,
  now = Date.now,
  attemptDirectory?: string,
) {
  // Production wiring for the optional test adapter shares the preview volume.
  // Exclusive creation also protects concurrent API instances using this volume.
  const marker =
    provider && attemptDirectory
      ? join(attemptDirectory, provider.reference + '.attempt')
      : undefined;
  if (marker && attemptDirectory) mkdirSync(attemptDirectory, { recursive: true, mode: 0o700 });
  const original = marker && attemptDirectory ? lstatSync(attemptDirectory) : undefined;
  function verifyStorage() {
    if (!original || !attemptDirectory) return;
    const current = lstatSync(attemptDirectory);
    if (!current.isDirectory() || original.dev !== current.dev || original.ino !== current.ino)
      throw Error('TEST_STORAGE_CHANGED');
    accessSync(attemptDirectory, constants.W_OK | constants.X_OK);
  }
  const attempted = () => Boolean(marker && lstatSync(marker, { throwIfNoEntry: false }));

  let mock: Awaited<ReturnType<typeof mockBank>> | undefined;
  let busy = false,
    expires = 0;
  const state: TestPayment = {
    mode: provider ? 'stripe' : 'local',
    recipient: provider?.recipient ?? 'Rezilient · demo account',
    amount: 100,
    state: attempted() ? 'unknown' : 'idle',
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
          if (existing || attempted() || state.state === 'unknown' || state.state === 'accepted')
            return update('unknown');
          verifyStorage();
          if ((await bank.availableCents()) < 100) return update('shortfall');
          expires = now() + 120000;
          return update('ready');
        }
        if (now() >= expires) return update('expired');
        update('unknown');
        const result = await submitReserved(
          marker
            ? {
                lookup: (p) => bank.lookup(p),
                availableCents: () => bank.availableCents(),
                submit: async (p) => {
                  verifyStorage();
                  writeFileSync(marker, '', { flag: 'wx', mode: 0o600, flush: true });
                  return bank.submit(p);
                },
              }
            : bank,
          payment,
        );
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
