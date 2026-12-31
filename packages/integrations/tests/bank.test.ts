import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { submitReserved } from '@rez-claims/domain';
import { bankRouteLab, SyntheticBank } from '@rez-claims/integrations';
const payment = { clientReference: randomUUID(), amountCents: 12500 };
const bank = (send: typeof fetch) => new SyntheticBank(9999, 'a'.repeat(64), send);

test('no payout on shortfall or invalid balance and no automatic resubmission after timeout', async () => {
  let availableCents = 12499,
    posts = 0;
  const client = bank(async (url, init) => {
    if (init?.method === 'POST') {
      posts++;
      throw Error('timeout');
    }
    if (String(url).endsWith('funding/')) return Response.json({ currency: 'USD', availableCents });
    return Response.json(
      { state: 'NOT_FOUND', clientReference: payment.clientReference },
      { status: 404 },
    );
  });
  await assert.rejects(submitReserved(client, payment), /AWAITING_FUNDS/);
  availableCents = -1;
  await assert.rejects(submitReserved(client, payment), /INVALID_BALANCE/);
  assert.equal(posts, 0);
  availableCents = 12500;
  await assert.rejects(submitReserved(client, payment), /BANK_OUTCOME_UNKNOWN/);
  assert.equal(posts, 1);
});
test('reject malformed, mismatched or unrecognized bank status and preserve rejection', async () => {
  const valid = { ...payment, state: 'REJECTED', bankReference: randomUUID(), currency: 'USD' };
  const from = (patch: object) => bank(async () => Response.json({ ...valid, ...patch }));
  for (const patch of [
    { clientReference: randomUUID() },
    { amountCents: 12501 },
    { currency: 'CAD' },
    { state: 'RETURNED' },
    { state: 'ACCEPTED', returnReference: randomUUID() },
    { state: 'RETURNED', returnReference: valid.bankReference },
    { state: 'unknown' },
    { bankReference: '' },
  ])
    await assert.rejects(submitReserved(from(patch), payment), /BANK_MISMATCH|INVALID_BANK_STATE/);
  assert.equal((await submitReserved(from({}), payment)).state, 'REJECTED');
});

import { dispatchReserved, type BankRecord, type BankStep } from '@rez-claims/domain';
test('a malformed bank reply never authorizes a retry or records another payout', async () => {
  const wrong = {
    ...payment,
    bankReference: randomUUID(),
    state: 'ACCEPTED' as const,
    clientReference: randomUUID(),
  };
  for (const phase of ['initial', 'pending', 'timeout', 'submit']) {
    let posts = 0,
      lookups = 0;
    const steps: string[] = [];
    const client = {
      kind: 'loopback-claims-bank' as const,
      availableCents: async () => 12500,
      lookup: async () => {
        lookups++;
        if (phase === 'initial') return undefined as unknown as BankRecord;
        return phase === 'pending' || lookups > 1 ? wrong : null;
      },
      submit: async () => {
        posts++;
        if (phase === 'timeout') throw Error('timeout');
        return wrong;
      },
    };
    await assert.rejects(
      dispatchReserved(client, async (step) => {
        steps.push(typeof step === 'string' ? step : 'persist');
        return step === 'inspect' ? { payment, pending: phase === 'pending' } : undefined;
      }),
      /BANK_MISMATCH/,
    );
    const submitted = phase === 'timeout' || phase === 'submit';
    assert.equal(posts, submitted ? 1 : 0);
    assert.deepEqual(steps, submitted ? ['inspect', 'authorize'] : ['inspect']);
    lookups = 0;
    await assert.rejects(submitReserved(client, payment), /BANK_MISMATCH/);
    assert.equal(posts, submitted ? 2 : 0);
  }
});

test('generic or contradictory missing responses cannot authorize submission', async () => {
  for (const missing of [
    null,
    'missing route',
    {},
    { state: 'NOT_FOUND', clientReference: randomUUID() },
    { state: 'NOT_FOUND', clientReference: payment.clientReference, bankReference: randomUUID() },
    { state: 'ACCEPTED', clientReference: payment.clientReference },
  ]) {
    let requests = 0;
    const client = bank(async (url, init) => {
      requests++;
      assert.ok(String(url).endsWith('status/' + payment.clientReference));
      assert.equal(init?.cache, 'no-store');
      return typeof missing === 'string'
        ? new Response(missing, { status: 404 })
        : Response.json(missing, { status: 404 });
    });
    await assert.rejects(submitReserved(client, payment), /BANK_OUTCOME_UNKNOWN/);
    assert.equal(requests, 1);
  }
});

test('contradictory funding and payout replies stay unconfirmed until a clean lookup', async () => {
  const settled = { ...payment, state: 'SETTLED', bankReference: randomUUID(), currency: 'USD' };
  let posts = 0;
  const client = bank(async (url, init) => {
    if (init?.method === 'POST') {
      posts++;
      return Response.json({ ...settled, error: 'DECLINED' });
    }
    if (String(url).endsWith('funding/'))
      return Response.json({ currency: 'USD', availableCents: 12500 });
    if (!posts)
      return Response.json(
        { state: 'NOT_FOUND', clientReference: payment.clientReference },
        { status: 404 },
      );
    return Response.json({ ...settled, outcome: 'REJECTED' });
  });
  const history: string[] = [];
  const inspect = async (step: BankStep) => {
    if (typeof step === 'string') history.push(step);
    else history.push('recorded');
    return step === 'inspect' ? { payment, pending: posts > 0 } : undefined;
  };
  await assert.rejects(dispatchReserved(client, inspect), /BANK_OUTCOME_UNKNOWN/);
  await assert.rejects(dispatchReserved(client, inspect), /BANK_MISMATCH/);
  assert.deepEqual(history, ['inspect', 'authorize', 'inspect']);
  const clean = bank(async () => Response.json(settled));
  await dispatchReserved(clean, inspect);
  assert.deepEqual(history.slice(3), ['inspect', 'recorded']);
  assert.equal(posts, 1);
  const blocked = bank(async () =>
    Response.json({ currency: 'USD', availableCents: 12500, frozen: true }),
  );
  await assert.rejects(blocked.availableCents(), /INVALID_BALANCE/);
});

test('ambiguous absence cannot trigger authorization or submission', async () => {
  const steps: string[] = [];
  const client = bank(async (url, init) => {
    if (init?.method === 'POST') throw Error('unexpected payout');
    if (String(url).endsWith('funding/'))
      return Response.json({ currency: 'USD', availableCents: 50000 });
    const body = '{"state":"ACCEPTED","st\\u0061te":"NOT_FOUND","clientReference":"' +
      payment.clientReference + '"}';
    return new Response(body, { status: 404 });
  });
  await assert.rejects(dispatchReserved(client, async step => {
    steps.push(String(step));
    return step === 'inspect' ? { payment, pending: false } : undefined;
  }), /BANK_OUTCOME_UNKNOWN/);
  assert.deepEqual(steps, ['inspect']);
});

test('reject duplicate decisions and cent tokens rounded by JSON decoding', async () => {
  const row = { ...payment, bankReference: randomUUID(), currency: 'USD', state: 'SETTLED' };
  const wire = JSON.stringify(row);
  for (const body of [
    wire.replace('{', '{"state":"REJECTED",'),
    wire.replace('"amountCents":12500', '"amountCents":12500.00000000000001'),
  ]) {
    const client = bank(async () => new Response(body));
    await assert.rejects(client.lookup(payment), /BANK_MISMATCH/);
    await assert.rejects(client.submit(payment), /BANK_MISMATCH/);
  }
  for (const token of ['12500.00000000000001', '1.25e4', '0,"availableCents":12500']) {
    const client = bank(async () => new Response('{"currency":"USD","availableCents":' + token + '}'));
    await assert.rejects(client.availableCents(), /INVALID_BALANCE/);
  }
});

test('dispatch reports the verified rejection even if the adapter mutates its original response', async () => {
  const reply: { state: 'ACCEPTED' | 'REJECTED' } & typeof payment & { bankReference: string } =
    { ...payment, state: 'REJECTED', bankReference: randomUUID() };
  const client = {
    kind: 'loopback-claims-bank' as const,
    lookup: async () => reply,
    availableCents: async () => assert.fail('unexpected balance request'),
    submit: async () => assert.fail('unexpected submission'),
  };
  await assert.rejects(dispatchReserved(client, async step => {
    if (step === 'inspect') return { payment, pending: true };
    assert.equal(typeof step === 'object' && 'state' in step && step.state, 'REJECTED');
    reply.state = 'ACCEPTED';
  }), /BANK_REJECTED/);
});

test('a pending lookup stays lookup-only when the source changes during the bank call', async () => {
  const row = { payment: { ...payment }, pending: true };
  const actions: string[] = [];
  const client = {
    kind: 'loopback-claims-bank' as const,
    async lookup() {
      row.pending = false;
      return null;
    },
    async availableCents() {
      actions.push('balance');
      return payment.amountCents;
    },
    async submit() {
      actions.push('post');
      return { ...payment, state: 'ACCEPTED' as const, bankReference: randomUUID() };
    },
  };
  await assert.rejects(dispatchReserved(client, async step => {
    actions.push(typeof step === 'string' ? step : 'record');
    return step === 'inspect' ? row : undefined;
  }), /BANK_OUTCOME_UNKNOWN/);
  assert.deepEqual(actions, ['inspect']);
  assert.equal(Object.isFrozen(row.payment), false);
});

test('the authorized amount and reference stay fixed through lookup, submission and timeout recovery', async () => {
  let cents = payment.amountCents;
  const row = { pending: false, payment: {
    clientReference: payment.clientReference,
    get amountCents() { return cents; },
  } };
  const seen: number[] = [];
  const reference = randomUUID();
  const client = {
    kind: 'loopback-claims-bank' as const,
    async lookup(p: typeof payment) {
      seen.push(p.amountCents);
      cents++;
      return seen.length === 1 ? null : { ...payment, state: 'ACCEPTED' as const, bankReference: reference };
    },
    async availableCents() { return 500000; },
    async submit(p: typeof payment): Promise<never> {
      seen.push(p.amountCents);
      throw Error('timeout');
    },
  };
  const history: BankStep[] = [];
  await dispatchReserved(client, async step => {
    history.push(step);
    return step === 'inspect' ? row : undefined;
  });
  assert.deepEqual(seen, [12500, 12500, 12500]);
  assert.deepEqual(history, ['inspect', 'authorize', { ...payment, state: 'ACCEPTED', bankReference: reference }]);
});

test('direct sandbox submission uses the validated values for the idempotency key and body', async () => {
  let reads = 0;
  const input = {
    get clientReference() { return ++reads === 1 ? payment.clientReference : randomUUID(); },
    get amountCents() { return reads === 1 ? payment.amountCents : 0; },
  };
  const client = bank(async (_url, init) => {
    assert.equal(new Headers(init?.headers).get('Idempotency-Key'), payment.clientReference);
    assert.deepEqual(JSON.parse(String(init?.body)), payment);
    return Response.json({ ...payment, currency: 'USD', state: 'ACCEPTED', bankReference: randomUUID() });
  });
  assert.equal((await client.submit(input)).state, 'ACCEPTED');
});

test('inbound bank checks cannot submit payments or read a different route', async () => {
  for (const flow of ['funding', 'status']) {
    const lab = await bankRouteLab(flow, 'rez-claims-demo/finance/' + flow + '/');
    try {
      await assert.rejects(lab.client.submit(payment), /BANK_UNAVAILABLE/);
      if (flow === 'status') await assert.rejects(lab.client.availableCents(), /BANK_UNAVAILABLE/);
      else await assert.rejects(lab.client.lookup(payment), /BANK_UNAVAILABLE/);
      assert.equal(lab.submissions(), 0);
    } finally {
      lab.close();
    }
  }
  for (const invalid of ['https://example.invalid/', 'rez-claims-demo/../', 'rez-claims-demo/'])
    await assert.rejects(bankRouteLab('status', invalid), /INVALID_TEST_BANK_PATH/);
  await assert.rejects(bankRouteLab('inbound', 'rez-claims-demo/file/'), /INVALID_TEST_BANK_PATH/);
});

test('Stripe requires a new scoped Finance decision after the transfer', async () => {
  const legs:string[]=[];
  const employeeId=randomUUID();
  const transfer={leg:'transfer' as const,employeeId,active:async()=>true};
  const payout={...transfer,leg:'payout' as const};
  let pending=false;
  const receipt={...payment,bankReference:randomUUID(),state:'ACCEPTED' as const};
  const route={
    kind:'stripe-connect-test' as const,
    async availableCents(){return payment.amountCents;},
    async lookup(){return null;},
    async submit():Promise<never>{throw Error('unexpected combined dispatch');},
    async sendLeg(input:typeof payment, approval:typeof transfer|typeof payout){
      assert.deepEqual(input,payment);
      legs.push(approval.leg);
      return approval.leg==='payout'?receipt:null;
    },
  };
  const run=async(step:BankStep)=>{
    if(step==='inspect') return {payment,pending};
    if(step==='authorize') pending=true;
    else assert.deepEqual(step,receipt);
  };
  await assert.rejects(dispatchReserved(route,run),/AUTHORIZATION_MISSING/);
  await assert.rejects(dispatchReserved(route,run,payout),/MISMATCH/);
  await dispatchReserved(route,run,transfer);
  assert.deepEqual(legs,['transfer']);
  await assert.rejects(dispatchReserved(route,run,transfer),/MISMATCH/);
  await assert.rejects(dispatchReserved(route,run),/UNKNOWN/);
  assert.deepEqual(legs,['transfer']);
  await dispatchReserved(route,run,payout);
  assert.deepEqual(legs,['transfer','payout']);
});
