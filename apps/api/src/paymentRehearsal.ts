import { accessSync, constants, mkdirSync, lstatSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { TestPayment, Operator } from '@rez-claims/contracts';
import { mockBank, type stripeSandbox } from '@rez-claims/integrations';
import { submitReserved, verifiedBankRecord } from '@rez-claims/domain';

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
  // Keep the first verified acceptance for this rehearsal even if a later
  // lookup is unavailable. Only a fresh local rehearsal resets the reference.
  let expectedReceipt: string | undefined;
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
        expectedReceipt = undefined;
        state.reference = null;
        return update('idle');
      }
      busy = true;
      try {
        if (!provider && !mock) mock = await mockBank();
        const bank = provider?.bank ?? mock!.client;
        state.reference ??= randomUUID();
        const payment = Object.freeze({ clientReference: state.reference, amountCents: 100 });
        const lookup = async () => {
          const reply = await bank.lookup(payment);
          return reply === null ? null : verifiedBankRecord(payment, reply);
        };
        if (action === 'check') {
          const existing = await lookup();
          if (existing?.state === 'ACCEPTED') {
            expectedReceipt ??= existing.bankReference;
            return existing.bankReference === expectedReceipt
              ? update('accepted', expectedReceipt)
              : update('unknown');
          }
          if (existing || attempted() || state.state === 'unknown' || state.state === 'accepted')
            return update('unknown');
          verifyStorage();
          const balance = await bank.availableCents();
          if (!Number.isSafeInteger(balance) || balance < 0) return update('unavailable');
          if (balance < 100) return update('shortfall');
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
        if (result.state !== 'ACCEPTED') return update('unknown');
        expectedReceipt ??= result.bankReference;
        const proof = await lookup();
        if (
          expectedReceipt !== result.bankReference ||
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
