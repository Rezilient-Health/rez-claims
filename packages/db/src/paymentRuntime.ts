import { createHash } from 'node:crypto';
import { operationsPayout, type OperationsGateway } from './operationsPayout.js';
import { OperationsGrant, SandboxRegistry, type PaymentSetupProfile } from '@rez-claims/contracts';
import type { Payout, SyntheticClaimBank, BankRecord } from '@rez-claims/domain';
import { PrismaClient, type Prisma } from './generated/prisma/client.js';
import { claimsAdapter } from './claimsAdapter.js';
import { paymentSetup, type SetupAssistant } from './paymentSetup.js';

type Tx = Prisma.TransactionClient;
type Scope = { organization: string; group: string };
const mismatch = () => Error('BANK_MISMATCH');

// Stable synthetic identifiers only. No real credentials or bank accounts.
function fixtureId(...parts: string[]) {
  const h = createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  return [h.slice(0,8), h.slice(8,12), '4'+h.slice(13,16), '8'+h.slice(17,20), h.slice(20,32)].join('-');
}

async function balance(tx: Tx, account: string) {
  const [row] = await tx.$queryRaw<{ available: bigint }[]>`
    SELECT (CASE WHEN b.replenished_at IS NULL THEN b.opening_cents ELSE 500000 END)
      - COALESCE(sum(r.amount) FILTER (WHERE v.claim_id IS NULL),0) AS available
    FROM local_batches b LEFT JOIN sandbox_bank_receipts r ON r.account=b.id
    LEFT JOIN sandbox_bank_returns v ON v.claim_id=r.claim_id
    WHERE b.id=${account}::uuid AND b.ready AND NOT b.s3_demo AND b.problem IS NULL
    GROUP BY b.id`;
  if (!row || row.available < 0n || row.available > 500000n) throw mismatch();
  return Number(row.available);
}

// Both synthetic adapters draw from one employer balance. A bank receipt
// alone never posts a claim settlement, releases an 835 or proves Epic posting.
function fixtureBank(db: PrismaClient, profile: PaymentSetupProfile): SyntheticClaimBank {
  const { account, id: connection } = profile;
  async function lookup(tx: Tx, payment: Payout): Promise<BankRecord | null> {
    const where = { claim_id: payment.clientReference };
    const receipt = await tx.sandbox_bank_receipts.findUnique({ where });
    if (!receipt) return null;
    if (receipt.connection !== connection || receipt.account !== account ||
        receipt.amount !== payment.amountCents) throw mismatch();
    const reversed = await tx.sandbox_bank_returns.findUnique({ where });
    const record = { ...payment, bankReference: receipt.reference };
    return reversed ? { ...record, state: 'RETURNED', returnReference: reversed.reference }
      : { ...record, state: 'SETTLED' };
  }
  return {
    kind: 'loopback-claims-bank',
    availableCents: () => balance(db, account),
    lookup: payment => lookup(db, payment),
    async submit(input) {
      const payment = Object.freeze({ ...input });
      const result = await db.$transaction(async tx => {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${account}, 1750))`;
        const prior = await lookup(tx, payment);
        if (prior) return prior;
        const latest = await tx.sandbox_payment_steps.findFirst({
          where: { connection }, orderBy: { revision: 'desc' },
        });
        if (!latest || !['selected','verified'].includes(latest.result)) throw mismatch();
        const claim_id = payment.clientReference;
        const instruction = await tx.local_bank_dispatch.findUniqueOrThrow({
          where: { claim_id }, include: { claim: true },
        });
        if (instruction.outcome !== null || instruction.amount !== payment.amountCents ||
            instruction.claim.batch_id !== account || instruction.claim.payment_state !== 'RESERVED' ||
            instruction.claim.payment_connection !== connection ||
            instruction.claim.version !== instruction.version ||
            await balance(tx, account) < instruction.amount) throw mismatch();
        const receipt = await tx.sandbox_bank_receipts.create({
          data: { claim_id, connection, account, amount: instruction.amount },
        });
        return { ...payment, bankReference: receipt.reference, state: 'ACCEPTED' as const };
      });
      // The second receiver deliberately loses the immediate response.
      if (profile.provider === 'sandbox-alternate') throw Error('BANK_OUTCOME_UNKNOWN');
      return result;
    },
  };
}

export async function paymentRuntime(
  env: NodeJS.ProcessEnv, url: string | undefined, scope: Scope | undefined, source: () => unknown,
  assistant?: SetupAssistant,
  stripe?: { read(): unknown; open(settings: OperationsGrant & {reference:string}, cents:number): OperationsGateway },
) {
  if (env.CLAIMS_FUNDING_MONITOR !== undefined &&
      (env.CLAIMS_FUNDING_MONITOR !== 'on' || env.CLAIMS_OPERATIONS_STRIPE !== 'test'))
    throw Error('INVALID_PAYMENT_CONFIGURATION');
  if (env.CLAIMS_OPERATIONS_STRIPE !== undefined &&
      (env.CLAIMS_OPERATIONS_STRIPE !== 'test' || !stripe || !env.CLAIMS_PAYMENT_REGISTRY))
    throw Error('INVALID_PAYMENT_CONFIGURATION');
  if (env.CLAIMS_PAYMENT_REGISTRY === undefined) return;
  if (env.CLAIMS_PAYMENT_REGISTRY !== 'sandbox' || env.CLAIMS_MANAGED_TEST !== 'on' ||
      env.CLAIMS_ENV !== 'local' || env.CLAIMS_DATA_MODE !== 'synthetic' ||
      env.CLAIMS_DIRECT_TEST || env.CLAIMS_STRIPE_REHEARSAL || env.CLAIMS_LOCAL_ROLE ||
      !url || !scope) throw Error('INVALID_PAYMENT_CONFIGURATION');
  const { organization, group, accounts } = SandboxRegistry.parse(source());
  if (organization !== scope.organization || group !== scope.group) throw mismatch();
  const db = new PrismaClient({ adapter: claimsAdapter(url) });
  try {
    const definitions: Parameters<typeof paymentSetup>[1][number][] = accounts.flatMap(account =>
      (['sandbox-bank','sandbox-alternate'] as const).map(provider => {
        const ref = (kind: string) => fixtureId(organization, group, account, provider, kind);
        const profile: PaymentSetupProfile = {
          id: ref('connection'), account, provider, environment: 'sandbox', organization,
          destination: provider === 'sandbox-bank' ? '•••• 0101' : '•••• 0202',
          credentialRef: ref('credential'), endpointRef: ref('endpoint'),
        };
        return { profile, fixtureRuns:true, bank: {
          id: profile.id, account, adapter: fixtureBank(db, profile), enabled: () => true,
          capabilities: ['funding','lookup','claimPayouts','settlement','returns'] as const,
        } };
      }),
    );
    if (env.CLAIMS_OPERATIONS_STRIPE === 'test' && stripe) {
      const parsed = OperationsGrant.safeParse(stripe.read());
      if (!parsed.success) throw mismatch();
      const grant = parsed.data;
      const {batch:account,claim,schedule,billingNpi,amount,platform,testBank,email} = grant;
      if (grant.organization !== organization || grant.group !== group || !accounts.includes(account)) throw mismatch();
      const provider = 'stripe-connect-test';
      const id = fixtureId(organization,group,account,provider,claim,schedule,billingNpi,String(amount),
        platform,grant.account,testBank,email);
      const reference = fixtureId('payment',organization,group,account,claim);
      const stripeRoute = operationsPayout(db,grant,id,reference,stripe.open({...grant,reference},amount),
        (batch,connection) => ['sandbox-bank','sandbox-alternate'].some(kind =>
          connection === fixtureId(organization,group,batch,kind,'connection')));
      const profile: PaymentSetupProfile = {id,account,provider,organization,environment:'sandbox',
        destination:'•••• '+testBank.slice(-4),credentialRef:fixtureId(id,'credential'),
        endpointRef:fixtureId(id,'endpoint',grant.payer,String(grant.fundingCents),...(grant.sandboxOperator ? [grant.sandboxOperator] : []))};
      definitions.push({profile,stripe:stripeRoute,bank:{id,account,adapter:stripeRoute.adapter,
        enabled:()=>true,capabilities:['funding','lookup','claimPayouts','settlement']}});
    }
    const ready = await db.local_batches.count({
      where: { id: { in: accounts }, ready: true, s3_demo: false, problem: null },
    });
    const known = await db.sandbox_payment_bindings.findMany({ where: { account: { in: accounts } } });
    if (ready !== accounts.length || known.some(b => !definitions.some(d =>
      d.profile.id === b.id && d.profile.account === b.account))) throw mismatch();
    const setup = paymentSetup(url, definitions, (viewer, org) =>
      org === organization && (viewer.role === 'admin' || viewer.role === 'finance'), assistant, group);
    // Server-owned, opt-in polling continues with no open browser. No payment
    // command, employee session or confirmation is available to this timer.
    let running: Promise<void> | undefined;
    function tick() {
      running ??= setup.monitorFunding().finally(() => { running = undefined; });
      return running;
    }
    const timer = env.CLAIMS_FUNDING_MONITOR === 'on' ? setInterval(tick, 60000).unref() : undefined;
    if (timer) void tick();
    return { ...setup, async close() {
      clearInterval(timer);
      await running;
      await Promise.all([setup.close(), db.$disconnect()]);
    } };
  } catch (error) {
    await db.$disconnect();
    throw error;
  }
}
