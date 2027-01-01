import { z } from 'zod';

const base = z.strictObject({
  account: z.uuidv4(),
  connection: z.uuidv4(),
  revision: z.int().nonnegative(),
  profileRevision: z.string().regex(/^[a-f0-9]{64}$/),
  confirmed: z.literal(true),
});
export const PaymentSetupCommand = z.union([
  base.extend({
    action:z.literal('set_funding_policy'), group:z.string().regex(/^SYN-[A-Z0-9-]{1,28}$/),
    policyRevision:z.int().nonnegative(), target:z.int().positive().max(2147483647),
    threshold:z.int().nonnegative(), reserve:z.int().nonnegative(),
  }).refine(p=>p.reserve<=p.threshold && p.threshold<=p.target && p.reserve<p.target),
  base.extend({action:z.literal('balance'), readiness:z.literal(true).optional()}),
  base.extend({action:z.literal('request_funding'), cents:z.int().positive()}),
  base.extend({action:z.literal('refresh_funds'),correctRejected:z.literal(true).optional(),request:z.uuid(),cents:z.int().min(50).max(1000000)}),
  base.extend({action:z.literal('fund'), cents:z.int().min(50).max(500000)}),
  base.extend({ action: z.enum(['connect', 'test', 'disable', 'reconnect', 'select']) }),
  base.extend({action:z.literal('verify'), automatic:z.literal(true)}),
  base.extend({
    action: z.literal('verify'),
    fundingVerified: z.literal(true),
    payeeVerified: z.literal(true),
    payoutVerified: z.literal(true),
  }),
]);
export type PaymentSetupCommand = z.infer<typeof PaymentSetupCommand>;
export const PaymentSetupProfile = z.strictObject({
  id: z.uuidv4(),
  account: z.uuidv4(),
  organization: z.string().regex(/^SYN-[A-Z0-9-]{1,28}$/),
  provider: z.enum(['sandbox-bank', 'sandbox-alternate', 'stripe-connect-test']),
  environment: z.literal('sandbox'),
  destination: z.string().regex(/^•••• [a-zA-Z0-9]{4}$/),
  endpointRef: z.uuidv4(),
  credentialRef: z.uuidv4(),
});
export type PaymentSetupProfile = z.infer<typeof PaymentSetupProfile>;

export const PaymentSetupBoard = z.array(PaymentSetupProfile.omit({
  credentialRef: true, endpointRef: true,
}).extend({
  fixtureRuns: z.literal(true).optional(),
  provisionedGroup: z.string().regex(/^SYN-[A-Z0-9-]{1,28}$/).optional(),
  profileRevision: z.string().regex(/^[a-f0-9]{64}$/),
  capabilities: z.array(z.enum(['merchantCharges', 'claimPayouts', 'funding', 'lookup',
    'settlement', 'returns', 'events', 'accounting', 'reporting'])),
  revision: z.int().nonnegative(),
  available: z.boolean(),
  current: z.boolean(),
  independent: z.boolean(),
  status: z.enum(['new','connected','failed','tested','verified','selected','disabled']),
  stripe: z.strictObject({
    payer: z.string(), platformSuffix:z.string().length(4), fundingCents:z.int().nullable(),
    position: z.strictObject({
      observed: z.iso.datetime(), expires:z.iso.datetime(), cash:z.int().nonnegative(), reserved:z.int().nonnegative(),
      committed:z.int().nonnegative(), settled:z.int().nonnegative(), returned:z.int().nonnegative(),
      unknown:z.int().nonnegative(), pending:z.int().nonnegative(), fresh:z.boolean(),
      available:z.int().nonnegative().nullable(), shortage:z.int().nonnegative().nullable(),
      request:z.int().nonnegative().nullable(), due:z.int().nonnegative().nullable(),
    }).optional(),
    refresh:z.strictObject({
      group:z.string().optional(), policyRevision:z.int().nonnegative().optional(),
      reserve:z.int().nonnegative().optional(),
      monitor:z.strictObject({
        state:z.enum(['checking','current','held','unavailable']),at:z.iso.datetime().optional(),
        cash:z.int().nonnegative().optional(),
      }).optional(),
      history:z.array(z.strictObject({
        id:z.uuid(),at:z.iso.datetime(),automated:z.boolean(),cents:z.int().positive(),available:z.int().nonnegative(),
        stage:z.enum(['requested','sending','confirmed','superseded']),reference:z.string().nullable(),
        deposit:z.strictObject({net:z.int().nonnegative(),fee:z.int().nonnegative(),
          refunded:z.int().nonnegative(),cleared:z.boolean(),disputed:z.boolean()}).optional(),
      })).max(50).optional(),
      limit:z.int().positive().optional(), formula:z.enum(["restore","shortfall"]).optional(),
      target:z.int().nonnegative(), threshold:z.int().nonnegative(), initial:z.int().nonnegative(),
      open:z.strictObject({id:z.uuid(),cents:z.int().positive(),sending:z.boolean(),correctable:z.literal(true).optional(),
        allowed:z.boolean(),due:z.iso.datetime(),recipients:z.array(z.string())}).nullable(),
      lastReference:z.string().nullable(),
      deposit:z.strictObject({net:z.int().nonnegative(),fee:z.int().nonnegative(),
        refunded:z.int().nonnegative(),cleared:z.boolean(),disputed:z.boolean()}).optional(),
    }).optional(),
    requestRecord:z.strictObject({
      id:z.uuid(),due:z.iso.datetime(),recipients:z.array(z.enum(['finance','admin'])),needsSecond:z.boolean(),
    }).optional(),
    requestedShortfall: z.int().positive().optional(),
    recovery:z.strictObject({
      stage:z.enum(['review','rejected','retrying','retry_rejected']),
      request:z.string().regex(/^req_…[a-zA-Z0-9]{4}$/),
    }).optional(),
    fundingState:z.enum(['none','requested','confirmed']), fundingRef:z.string().nullable(),
    singleOperator: z.boolean().optional(), offline: z.boolean(), claim: z.uuid(), schedule: z.uuid(), providerSuffix: z.string().regex(/^[0-9]{4}$/),
    recipient: z.string().regex(/^[a-zA-Z0-9]{4}$/), amount: z.int().positive(),
    readinessCents: z.int().nonnegative().optional(),
    available: z.int().nonnegative().nullable(), enabled: z.boolean(), bound: z.boolean(),
    events: z.array(z.strictObject({
      stage: z.enum(['sending','transferred','paying','pending','in_transit','paid','failed','canceled']),
      reference: z.string().regex(/^(tr|po)_…[a-zA-Z0-9]{4}$/).nullable(), at: z.iso.datetime(),
    })),
  }).optional(),
  history: z.array(z.strictObject({
    revision: z.int().positive(),
    role: z.enum(['admin','finance']),
    command: z.enum(['connect','test','verify','select','disable','reconnect']),
    result: z.enum(['connected','tested','failed','verified','selected','disabled']),
    at: z.iso.datetime(),
  })),
}));
export type PaymentSetupBoard = z.infer<typeof PaymentSetupBoard>;

// Provisioned by the managed sandbox host only. No bank addresses or keys.
export const SandboxRegistry = z.strictObject({
  organization: PaymentSetupProfile.shape.organization,
  group: z.string().regex(/^SYN-[A-Z0-9-]{1,28}$/),
  accounts: z.array(z.uuidv4().regex(/^[a-f0-9-]+$/)).min(1).max(20),
}).refine(input => new Set(input.accounts).size === input.accounts.length);

export const paymentChecks = [
  ['funding', 'Funding'], ['claimPayouts', 'Payouts'], ['lookup', 'Status'],
  ['settlement', 'Settlement'], ['returns', 'Returns'],
] as const;

type Step = Exclude<PaymentSetupCommand['action'], 'set_funding_policy'|'disable'|'refresh_funds'|'fund'|'balance'|'request_funding'>;
const steps: Record<PaymentSetupBoard[number]['status'], Step | null> = {
  new: 'connect', disabled: 'reconnect', failed: 'test', connected: 'test',
  tested: 'verify', verified: 'select', selected: null,
};

export type PaymentRouteState = Pick<PaymentSetupBoard[number], 'account' | 'provider' | 'status' | 'available' | 'current' | 'capabilities'> & {
  stripe?: { claim: string; bound?: boolean; enabled: boolean } | undefined;
};
function checks(row: PaymentRouteState) {
  const missing = paymentChecks.filter(([key]) =>
    !(row.provider === 'stripe-connect-test' && key === 'returns') && !row.capabilities.includes(key)).map(([key]) => key);
  const blocked = !row.available || missing.length > 0;
  const step = steps[row.status];
  const owner = blocked ? 'admin' : step === 'verify' ? 'finance' : step ? 'admin' : null;
  return { missing, blocked, step, owner };
}

// Both the restricted claim read and the privileged setup board use this routing decision.
export function paymentBlocker<T extends PaymentRouteState>(board: T[], account: string, claim: string) {
  const routes = board.filter(r => r.account === account);
  const stripe = routes.find(r => r.stripe?.claim === claim);
  if (stripe?.stripe?.bound) return;
  const row = stripe ?? routes.find(r => r.current) ??
    routes.find(r => !r.stripe && r.status !== 'new') ?? routes.find(r => !r.stripe);
  // An empty scoped result is different from a usable binding. Never
  // substitute a different account or another claim's unselected grant.
  if (!row) return { row: null, blocked: true, unauthorized: false, finance: false };
  const { blocked, owner } = checks(row);
  const unauthorized = !!row.stripe && (!row.stripe.enabled || row.stripe.claim !== claim);
  if (row.current && !blocked && !unauthorized) return;
  return { row, blocked, unauthorized, finance: !unauthorized && owner === 'finance' };
}

// This is the entire evidence boundary for a setup assistant. Do not spread the
// connection, workspace, staff history or bank data into an assistance request.
export function paymentReadiness(row: PaymentSetupBoard[number], viewer: 'finance' | 'admin') {
  const { missing, blocked, step, owner } = checks(row);
  const conflict = !blocked && viewer === owner && !row.independent && !row.stripe?.singleOperator &&
    (step === 'verify' || step === 'select');
  const action = viewer === owner && !conflict && !blocked ? step : null;
  const recentTests = row.history.filter(event => event.command === 'test').slice(0, 3)
    .map(event => event.result === 'tested' ? 'passed' : 'failed');
  return { viewer, owner, step, action, conflict, missing, recentTests, available: row.available, status: row.status };
}

export type SetupEvidence = ReturnType<typeof paymentReadiness>;
export function setupChecklist(e: SetupEvidence): string[] {
  if (!e.available || e.missing.length) {
    const missing = paymentChecks.filter(([key]) => e.missing.includes(key)).map(([, label]) => label);
    return [
      ...(e.available ? [] : ['Integration must restore access to the original connection.']),
      ...(missing.length ? ['Ask Integration to confirm support for ' + missing.join(', ').toLowerCase() + '.'] : []),
      'Keep affected payments on hold. Refresh after the access review.',
    ];
  }
  if (e.conflict) return [
    'You took part in an earlier step under a different role.',
    e.step === 'verify' ? 'Another Finance employee must verify this connection.'
      : 'Another Integration admin must select this connection.',
  ];
  if (e.owner && e.owner !== e.viewer) return e.owner === 'finance'
    ? ['The access test passed. Finance must independently match the funding account, provider and destination.',
       'Refresh after Finance verifies readiness. Selection is a separate step.']
    : ['Integration must complete the current setup step.',
       e.step === 'select' ? 'New reservations can use this bank only after selection.'
         : 'Wait for a successful access test before verifying the funding and enrollment records.'];
  switch (e.step) {
    case 'connect': return ['Match the employer and masked destination to the approved setup request.',
      'Confirm the connection, then test access before handing off to Finance.'];
    case 'reconnect': return ['Check why access was disabled before reconnecting the same destination.',
      'Repeat the access test and independent Finance review before selection.'];
    case 'test': return [e.status === 'failed' ?
      'The last test failed. Check access and bank availability before retrying. The cause is unconfirmed.'
      : 'Check that the bank supports all five required functions.',
      'Run the read-only test. A pass sends this connection to Finance for review.'];
    case 'verify': return ['Match the employer funding account to the approved funding record.',
      'Compare the payee and masked destination with independent enrollment evidence.',
      'Confirm payout readiness separately. Leave verification open if any evidence is missing.'];
    case 'select': return ['Confirm that Finance verified this destination and that the change is authorized.',
      'Selection affects new reservations only. Monitor pending payments at their original bank.'];
    case null: return ['New reservations use this connection. Earlier reservations keep their original bank.',
      e.viewer === 'finance' ? 'Check each payment separately before release.' : 'Keep prior connections available for reconciliation.'];
  }
}

// The assistant can prioritize these checks, never submit a setup command.
export const SetupQuestion = base.omit({ confirmed: true });
export type SetupQuestion = z.infer<typeof SetupQuestion>;
export const setupDiagnostics = {
  scope: 'Check that the assigned sandbox authorization still covers this funding source.',
  availability: 'Check the bank service status and the time of the last failed test.',
  balance: 'Verify that the bank returned a valid available balance.',
};
export const SetupAdvice = z.strictObject({
  first: z.enum(['scope','availability','balance']),
  finding: z.literal('unconfirmed'),
});
export type SetupAdvice = z.infer<typeof SetupAdvice>;

// Secret mount only. A grant pins one synthetic claim and a ceiling equal to
// the reviewed amount. The actual instruction comes from the claim ledger.
export const OperationsGrant = z.strictObject({
  organization: PaymentSetupProfile.shape.organization, group: z.string().regex(/^SYN-[A-Z0-9-]{1,28}$/),
  batch: z.uuidv4(), claim: z.uuidv4(), schedule: z.uuid(), billingNpi: z.string().regex(/^\d{10}$/),
  amount: z.int().positive().max(500000), authorized: z.boolean(),
  payer: z.string().regex(/^[A-Za-z][A-Za-z0-9 .-]{1,45}$/),
  fundingPolicy: z.strictObject({
    sandboxLimit:z.int().min(50).max(1000000).optional(),
    initial:z.int().nonnegative(), target:z.int().nonnegative(),threshold:z.int().nonnegative(),
    formula:z.enum(['restore','shortfall']),maxAgeMs:z.int().positive().max(300000),
    noticeMs:z.int().nonnegative().max(86400000), recipients:z.array(z.enum(['finance','admin'])).min(1).max(2),
    approvals:z.int().min(1).max(2)
  }).refine(p=>p.threshold<=p.target && new Set(p.recipients).size===p.recipients.length).optional(),
  // Host-only attestation from the matched Stripe request log, never a browser assertion.
  rejectedTransfer:z.strictObject({
    request:z.string().regex(/^req_[a-zA-Z0-9]{8,64}$/), observed:z.iso.datetime(),
    group:z.string().regex(/^operations-[a-f0-9-]{36}$/), destination:z.string(), platform:z.string(),
    cents:z.int().positive(), currency:z.literal('usd'), status:z.literal(400),
    reason:z.literal('insufficient_capabilities_for_transfer'),
  }).optional(),
  rejectedRefresh:z.strictObject({request:z.uuid(),cents:z.int().min(50).max(1000000),
    observed:z.iso.datetime(),reason:z.literal('unsupported_payment_method_types'),keyConflictAt:z.iso.datetime().optional()}).optional(),
  sandboxOperator: z.uuidv4().optional(), fundingCents: z.int().min(50).max(500000).optional(),
  platform: z.string().regex(/^acct_[a-zA-Z0-9]{8,}$/),
  account: z.string().regex(/^acct_[a-zA-Z0-9]{8,}$/),
  testBank: z.string().regex(/^ba_[a-zA-Z0-9]{8,}$/),
  email: z.email().regex(/@(rezilienthealth|example)\.com$/i), key: z.string().regex(/^(sk|rk)_test_[a-zA-Z0-9]{12,}$/),
});
export type OperationsGrant = z.infer<typeof OperationsGrant>;
