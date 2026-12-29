import assert from 'node:assert/strict';
import { submitReserved } from '@rez-claims/domain';
import { stripeClaimFixture } from '@rez-claims/integrations';

// Shadow the same approved reservation. The fixture has no connection to AWS,
// Stripe, the claims ledger or the separate $1 merchant purchase flow.
export async function verifyStripeSchedule(claim, expected) {
  assert.equal(claim.claim, 'APPROVED');
  assert.equal(claim.payment, 'RESERVED');
  const { review, submission } = claim;
  assert.ok(review.eligible && review.schedule);
  assert.equal(review.lines.length, 1);
  const [line] = review.lines;
  assert.ok(line.entryId && !line.hold);
  assert.equal(line.code, submission.lines[0].code);
  assert.equal(line.billed, submission.billedCents);
  assert.equal(line.units, '1');
  assert.equal(line.rate, expected.paid);
  assert.equal(line.paid, review.total);
  assert.equal(line.paid + line.adjustment, line.billed);
  assert.equal(review.total, expected.paid);
  return exerciseAmount(claim.id, review.total, expected.paid, line.billed);
}

// Local serialization check only. A proposed rate is never promoted to a claim.
export async function exerciseAmount(reference, cents, expectedCents, mismatch) {
  const payment = { clientReference: reference, amountCents: cents };
  const account = 'acct_SyntheticOnly';
  const destination = 'ba_SyntheticOnly';
  const group = 'rez-claims-demo-' + reference;
  let available = cents - 1;
  const transfers = [];
  const payouts = [];
  const transport = async (input, { headers, body }) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://api.stripe.com');
    if (url.pathname === '/v1/accounts/' + account)
      return Response.json({
        object: 'account',
        id: account,
        email: 'fixture@rezilienthealth.com',
        capabilities: { transfers: 'active' },
        payouts_enabled: true,
      });
    if (url.pathname === '/v1/accounts/' + account + '/external_accounts/' + destination)
      return Response.json({
        object: 'bank_account',
        id: destination,
        account,
        status: 'verified',
        country: 'US',
        currency: 'usd',
      });
    if (url.pathname === '/v1/balance')
      return Response.json({
        object: 'balance',
        livemode: false,
        available: [{ currency: 'usd', amount: available }],
      });
    const payout = url.pathname === '/v1/payouts';
    assert.ok(payout || url.pathname === '/v1/transfers');
    assert.equal(headers.get('Stripe-Account'), payout ? account : null);
    if (!body) {
      assert.equal(
        url.searchParams.get(payout ? 'destination' : 'transfer_group'),
        payout ? destination : group,
      );
      return Response.json({ object: 'list', has_more: false, data: payout ? payouts : transfers });
    }
    assert.equal(headers.get('Idempotency-Key'), payout ? group + '-payout' : group);
    const base = { currency: 'usd', amount: String(expectedCents) };
    const common = { livemode: false, currency: 'usd', amount: Number(body.get('amount')) };
    if (payout) {
      assert.deepEqual(Object.fromEntries(body), {
        ...base,
        destination,
        method: 'standard',
        'metadata[rehearsal]': reference,
        'metadata[transfer]': transfers[0].id,
      });
      payouts.push({
        ...common,
        object: 'payout',
        id: 'po_fixture',
        status: 'pending',
        destination,
        type: 'bank_account',
        method: 'standard',
        automatic: false,
        metadata: { rehearsal: reference, transfer: transfers[0].id },
      });
    } else {
      assert.deepEqual(Object.fromEntries(body), {
        ...base,
        destination: account,
        transfer_group: group,
      });
      transfers.push({
        ...common,
        object: 'transfer',
        id: 'tr_fixture',
        transfer_group: group,
        destination: account,
        reversed: false,
        amount_reversed: 0,
      });
    }
    throw Error('LOST_REPLY');
  };
  const restart = () => stripeClaimFixture(payment, transport);
  await assert.rejects(submitReserved(restart().bank, payment), /AWAITING_FUNDS/);
  await assert.rejects(
    restart().bank.submit({ ...payment, amountCents: mismatch }),
    /INVALID_TEST_TRANSFER/,
  );
  assert.equal(transfers.length, 0);
  available = cents;
  const transfer = await submitReserved(restart().bank, payment);
  assert.equal(transfer.state, 'ACCEPTED');
  assert.deepEqual(await submitReserved(restart().bank, payment), transfer);
  assert.equal(transfers.length, 1);
  assert.equal(payouts.length, 0);
  const { payout } = restart();
  assert.equal(await payout.funds(), cents);
  assert.equal(await payout.lookup(transfer.bankReference), null);
  await assert.rejects(payout.submit(transfer.bankReference), /LOST_REPLY/);
  const lookup = () => restart().payout.lookup(transfer.bankReference);
  assert.equal((await lookup()).status, 'pending');
  payouts[0].amount++;
  await assert.rejects(lookup(), /UNVERIFIED_PAYOUT/);
  payouts[0].amount--;
  payouts[0].status = 'paid';
  assert.equal((await lookup()).status, 'paid');
  assert.equal(payouts.length, 1);
  return transfer.amountCents;
}
