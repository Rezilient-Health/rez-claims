import { createHash } from 'node:crypto';
import { type PaymentRouteState, paymentBlocker, SetupQuestion, SetupAdvice, paymentReadiness, PaymentSetupBoard, PaymentSetupCommand, PaymentSetupProfile, VerifiedEmployee } from '@rez-claims/contracts';
import { PaymentRoutes, type SandboxConnection, type ClaimRoute } from '@rez-claims/domain';
import { PrismaClient, type Prisma } from './generated/prisma/client.js';
import { claimsAdapter } from './claimsAdapter.js';

type Definition = { fixtureRuns?: boolean; profile: PaymentSetupProfile; bank: SandboxConnection;
  stripe?: ReturnType<typeof import('./operationsPayout.js').operationsPayout> };
type Tx = Prisma.TransactionClient;
type Operation = Parameters<PaymentRoutes['resolve']>[2];
const mismatch = () => Error('BANK_MISMATCH');

// The host supplies trusted account grants and resolves credential references.
// No submitted endpoint, credential, organization, grant or adapter is accepted.
export type SetupAssistant = {
  complete(input: {
    instructions: string;
    evidence: ReturnType<typeof paymentReadiness>;
    schema: object;
    signal: AbortSignal;
  }): Promise<string>;
};

export function paymentSetup(
  url: string,
  definitions: readonly Definition[],
  assigned: (employee: VerifiedEmployee, organization: string) => boolean,
  assistant?: SetupAssistant,
  provisionedGroup?: string,
) {
  const db = new PrismaClient({ adapter: claimsAdapter(url) });
  const profiles = definitions.map(({ profile, bank, stripe, fixtureRuns }) => {
    const parsed = PaymentSetupProfile.parse(profile);
    if ((parsed.provider === 'stripe-connect-test') !== !!stripe ||
        (stripe ? bank.adapter !== stripe.adapter : bank.adapter.kind !== 'loopback-claims-bank')) throw mismatch();
    if (parsed.id !== bank.id || parsed.account !== bank.account) throw mismatch();
    const capabilities = [...new Set(bank.capabilities)].sort();
    const fingerprint = createHash('sha256').update(JSON.stringify([parsed, capabilities])).digest('hex');
    return { ...parsed, stripe, fingerprint, capabilities, enabled: bank.enabled,
      fixtureRuns: fixtureRuns === true && !stripe && parsed.provider !== 'stripe-connect-test' };
  });
  for (const p of profiles) {
    if (profiles.some(q => q.account === p.account && q.organization !== p.organization) ||
        profiles.some(q => q.id !== p.id && q.credentialRef === p.credentialRef)) throw mismatch();
  }
  const routes = new PaymentRoutes(definitions.map(d => d.bank), () => undefined);
  type Profile = typeof profiles[number];

  async function state(tx: Tx, p: Profile) {
    const [binding, latest, selected, recent] = await Promise.all([
      tx.sandbox_payment_bindings.findUnique({ where: { id: p.id } }),
      tx.sandbox_payment_steps.findFirst({ where: { account: p.account }, orderBy: { revision: 'desc' } }),
      tx.sandbox_payment_steps.findFirst({ where: { account: p.account, result: 'selected' }, orderBy: { revision: 'desc' } }),
      tx.sandbox_payment_steps.findFirst({ where: { connection: p.id }, orderBy: { revision: 'desc' } }),
    ]);
    if (!!binding !== !!recent) throw mismatch();
    if (binding && (binding.account !== p.account || binding.fingerprint !== p.fingerprint)) throw mismatch();
    const status = recent?.result ?? 'new';
    const current = status === 'selected' && selected?.connection === p.id;
    return {
      revision: latest?.revision ?? 0,
      status: status === 'selected' && !current ? 'verified' : status,
      current,
    };
  }

  async function lock(tx: Tx, account: string) {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${account}, 1750))`;
    await tx.local_batches.findFirstOrThrow({ where: { id: account, ready: true, s3_demo: false, problem: null } });
  }

  type Monitor = NonNullable<NonNullable<NonNullable<PaymentSetupBoard[number]['stripe']>['refresh']>['monitor']>;
  const observations = new Map<string,Monitor>();
  async function monitorFunding() {
    for (const profile of profiles) {
      const stripe = profile.stripe;
      const monitor = stripe?.monitor;
      if (!stripe || !monitor) continue;
      const selected = async (tx:Tx) => {
        await lock(tx, profile.account);
        const route = await state(tx,profile);
        if (!route.current || !profile.enabled() || !profile.capabilities.includes('funding')) return;
        await stripe.checkRoute(tx);
        return route.revision;
      };
      try {
        const revision = await db.$transaction(selected);
        if (revision===undefined) { observations.delete(profile.id); continue; }
        if (!observations.has(profile.id)) observations.set(profile.id,{state:'checking'});
        const result = await monitor.read();
        const status = await db.$transaction(async tx => {
          if (revision !== await selected(tx)) throw mismatch();
          return monitor.apply(tx,result);
        });
        observations.set(profile.id,{state:status?'current':'held',
          at:new Date(result.balance.observed).toISOString(),cash:result.balance.cash});
      } catch {
        observations.set(profile.id,{state:'unavailable'});
      }
    }
  }

  // Check all previous steps, including those outside the displayed history.
  async function independent(tx: Tx, connection: string, actor: VerifiedEmployee) {
    return !(await tx.sandbox_payment_steps.findFirst({
      where: { connection, role: actor.role === 'admin' ? 'finance' : 'admin', employee: actor.employeeId },
      select: { revision: true },
    }));
  }

  async function access(
    viewer: VerifiedEmployee, session: () => Promise<boolean>, input?: PaymentSetupCommand,
  ) {
    const actor = VerifiedEmployee.parse(viewer);
    if (!['finance', 'admin'].includes(actor.role)) throw Error('ROLE_DENIED');
    const allowed = (p: Profile) => assigned({ ...actor }, p.organization) === true;
    const authorize = async () => {
      if (!(await session()) || actor.expiresAt <= Date.now()) throw Error('SERVICE_DENIED');
    };
    await authorize();
    const visible = profiles.filter(allowed);
    let readinessCents: number | undefined;
    if (input) {
      const cmd = PaymentSetupCommand.parse(input);
      const p = visible.find(row => row.id === cmd.connection && row.account === cmd.account);
      if (!p || (cmd.action === 'set_funding_policy' || cmd.action === 'verify' || cmd.action === 'refresh_funds' || cmd.action === 'fund' || cmd.action === 'balance' || cmd.action === 'request_funding' ? 'finance' : 'admin') !== actor.role) throw Error('ROLE_DENIED');
      const preview = cmd.action === 'balance' && cmd.readiness;
      const automatic = preview || (cmd.action === 'verify' && !!p.stripe);
      if (cmd.action === 'verify' && 'automatic' in cmd && !p.stripe) throw mismatch();
      const validate = async (tx: Tx) => {
        const { status, revision } = await state(tx, p);
        if (revision !== cmd.revision || cmd.profileRevision !== p.fingerprint) throw mismatch();
        const permitted: Record<PaymentSetupCommand['action'], string[]> = {
          set_funding_policy:['selected'], balance: preview ? ['tested'] : ['selected'], refresh_funds:['selected'], fund: ['selected'], request_funding: ['selected'], connect: ['new'], test: ['connected', 'failed'], verify: ['tested'],
          select: ['verified'], disable: ['connected', 'failed', 'tested', 'verified', 'selected'],
          reconnect: ['disabled'],
        };
        if (!permitted[cmd.action].includes(status)) throw mismatch();
        // A role change cannot turn the preparer into the independent verifier
        // or let that verifier select their own decision for future payments.
        if ((preview || cmd.action === 'verify' || cmd.action === 'select' || cmd.action === 'refresh_funds' || cmd.action === 'fund') && !p.stripe?.singleOperator(actor.employeeId) && !await independent(tx, p.id, actor))
          throw Error('ROLE_DENIED');
        if (automatic) {
          if (!p.stripe || !p.enabled()) throw mismatch();
          await p.stripe.checkRoute(tx);
        }
      };
      if (automatic) {
        await db.$transaction(async tx => { await lock(tx,p.account); await validate(tx); });
        readinessCents = await p.stripe!.readiness();
      }
      if (cmd.action === 'set_funding_policy') {
        const stripe = p.stripe;
        if (!stripe || !p.enabled() || !p.capabilities.includes('funding')) throw mismatch();
        await db.$transaction(async tx => {
          await lock(tx,p.account);
          await validate(tx);
          await stripe.savePolicy(tx,actor.employeeId,cmd);
          await authorize();
        });
        observations.delete(p.id);
      } else if(cmd.action === 'balance') {
        if (!p.stripe || !p.enabled()) throw mismatch();
        let observation: Awaited<ReturnType<typeof p.stripe.checkBalance>> | undefined;
        if (!preview) {
          await db.$transaction(async tx=>{ await lock(tx,p.account); await validate(tx); });
          observation = await p.stripe.checkBalance();
        }
        await db.$transaction(async tx => {
          await lock(tx,p.account);
          await validate(tx);
          await authorize();
          if (observation) await p.stripe!.evaluateRefresh(tx,actor.employeeId,observation);
          await tx.audit_events.create({data:{
            entity:'payment_connection', entity_id:p.id, actor:'sandbox finance',
            employee_id:actor.employeeId, employee_role:actor.role, action:preview ? 'PAYOUT_ROUTE_CHECKED' : 'PAYER_BALANCE_CHECKED',
          }});
        });
      } else if (cmd.action === 'refresh_funds') {
        const stripe = p.stripe;
        if (!stripe || !p.enabled() || !p.capabilities.includes('funding')) throw mismatch();
        await db.$transaction(async tx=>{ await lock(tx,p.account); await validate(tx); });
        const observation = await stripe.requestEvidence(cmd.correctRejected ? cmd : undefined);
        await db.$transaction(async tx=>{
          await lock(tx,p.account);
          await validate(tx);
          await stripe.evaluateRefresh(tx,actor.employeeId,observation,cmd);
          await authorize();
        });
        await authorize();
        await stripe.completeRefresh(actor.employeeId,cmd,observation.cash);
      } else if (cmd.action === 'request_funding') {
        const stripe = p.stripe;
        if (!stripe || !p.enabled()) throw mismatch();
        await db.$transaction(async tx => { await lock(tx,p.account); await validate(tx); });
        const available = await stripe.requestEvidence();
        await db.$transaction(async tx => {
          await lock(tx,p.account);
          await validate(tx);
          await authorize();
          await stripe.requestFunding(tx, actor.employeeId, cmd.cents, available);
        });
      } else if(cmd.action === 'fund') {
        const stripe=p.stripe;
        if(!stripe || !p.enabled()) throw mismatch();
        await stripe.checkShortfall();
        // Commit the one-shot intent before the external call. An ambiguous
        // response stays on hold for reconciliation, including after restart.
        await db.$transaction(async tx=>{
          await lock(tx,p.account);
          await validate(tx);
          await stripe.prepare(tx,actor.employeeId,cmd.cents);
          await authorize();
        });
        await authorize();
        await stripe.fund(actor.employeeId,cmd.cents);
      } else {
        let result: string = {
          connect: 'connected', reconnect: 'connected', disable: 'disabled', verify: 'verified',
          test: 'tested', select: 'selected',
        }[cmd.action];
        if (cmd.action === 'test') {
          // Health is read-only and runs without a transaction or reservation lock.
          await db.$transaction(async tx => {
            await lock(tx, p.account);
            await validate(tx);
          });
          try {
            const cents = await routes.resolve(p.account, p.id, 'payout').availableCents();
            if (!Number.isSafeInteger(cents) || cents < 0) result = 'failed';
          } catch { result = 'failed'; }
        }
        await db.$transaction(async tx => {
          await lock(tx, p.account);
          await validate(tx);
          if (cmd.action === 'select' || cmd.action === 'verify') routes.resolve(p.account, p.id, 'payout');
          if (cmd.action === 'connect') await p.stripe?.bind(tx);
          if (cmd.action === 'connect') await tx.sandbox_payment_bindings.create({
            data: { id: p.id, account: p.account, credential_scope: p.credentialRef, fingerprint: p.fingerprint },
          });
          const audit = await tx.audit_events.create({ data: {
            entity: 'payment_connection', entity_id: p.id,
            actor: 'sandbox ' + actor.role, employee_id: actor.employeeId, employee_role: actor.role,
            action: ('payment_' + cmd.action + '_' + result).toUpperCase(),
          } });
          await tx.sandbox_payment_steps.create({ data: {
            account: p.account, connection: p.id, revision: cmd.revision + 1,
            employee: actor.employeeId, role: actor.role, command: cmd.action, result, audit: audit.id,
          } });
          await authorize();
          if (!allowed(p)) throw Error('ROLE_DENIED');
        });
      }
    }
    const board = await db.$transaction(async tx => Promise.all(visible.map(async p => ({
      id: p.id, account: p.account, provider: p.provider, organization: p.organization,
      ...(p.fixtureRuns ? {fixtureRuns:true} : {}),
      ...(provisionedGroup ? {provisionedGroup} : {}),
      environment: p.environment, destination: p.destination, profileRevision: p.fingerprint,
      ...(p.stripe ? {stripe:{...await p.stripe.report(tx,actor.employeeId,observations.get(p.id)),
        ...(input?.action === 'balance' && input.readiness && input.connection === p.id ? { readinessCents } : {}),
        singleOperator:p.stripe.singleOperator(actor.employeeId)}} : {}),
      history: (await tx.sandbox_payment_steps.findMany({
        where: { connection: p.id }, orderBy: { revision: 'desc' }, take: 10,
        select: { command: true, result: true, role: true, revision: true, created_at: true },
      })).map(({ created_at, ...step }) => ({ ...step, at: created_at.toISOString() })),
      independent: await independent(tx, p.id, actor),
      capabilities: [...p.capabilities], available: p.enabled() === true, ...await state(tx, p),
    }))), { isolationLevel: 'RepeatableRead' });
    await authorize();
    if (!visible.every(allowed)) throw Error('ROLE_DENIED');
    return PaymentSetupBoard.parse(board);
  }

  // Only a fresh, unexplained test failure has multiple checks to prioritize.
  // Use the same authorized snapshot before and after the asynchronous call.
  async function diagnose(viewer: VerifiedEmployee, session: () => Promise<boolean>, input: SetupQuestion) {
    const request = SetupQuestion.parse(input);
    if (!assistant || viewer.role !== 'admin') throw Error('ROLE_DENIED');
    async function inspect() {
      const rows = await access(viewer, session);
      const row = rows.find(item => item.id === request.connection && item.account === request.account);
      if (!row || row.profileRevision !== request.profileRevision || row.revision !== request.revision)
        throw mismatch();
      const evidence = paymentReadiness(row, 'admin');
      if (evidence.status !== 'failed' || evidence.action !== 'test') throw mismatch();
      return evidence;
    }
    const evidence = await inspect();
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 15000);
    try {
      const raw = await Promise.race([
        assistant.complete({
          evidence,
          instructions: 'A synthetic claims bank access test failed. Review recent tests, newest first. Prioritize one manual diagnostic check. Scope covers authorization, availability covers an outage, balance covers a malformed response. No root cause is confirmed. Never approve, change connections or request bank data.',
          schema: { type: 'object', additionalProperties: false, required: ['first','finding'],
            properties: { first: { type:'string', enum:['scope','availability','balance'] },
              finding: { type:'string', enum:['unconfirmed'] } } },
          signal: controller.signal,
        }),
        new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(mismatch()), {once:true})),
      ]);
      if (typeof raw !== 'string' || raw.length > 256) throw mismatch();
      const advice = SetupAdvice.parse(JSON.parse(raw));
      await inspect();
      await db.$transaction(async tx => {
        await lock(tx, request.account);
        const p = profiles.find(profile => profile.id === request.connection && profile.account === request.account);
        if (!p || !p.enabled() || !assigned({ ...viewer }, p.organization)) throw mismatch();
        const current = await state(tx, p);
        if (current.revision !== request.revision || current.status !== 'failed') throw mismatch();
        await tx.audit_events.create({ data: {
          entity: 'payment_connection', entity_id: p.id, actor: 'sandbox admin',
          employee_id: viewer.employeeId, employee_role: viewer.role,
          action: ('payment_diagnostic_' + advice.first + '_revision_' + current.revision).toUpperCase(),
        } });
        if (!await session() || viewer.expiresAt <= Date.now()) throw Error('SERVICE_DENIED');
      });
      return advice;
    } finally {
      clearTimeout(deadline);
    }
  }

  async function solo(tx: Tx, account: string, claim: string, employee: string, bound: string | null) {
    await lock(tx, account);
    const p = profiles.find(row => row.account === account && row.stripe?.singleOperator(employee, claim));
    if (!p || !p.enabled()) return false;
    const current = await state(tx, p);
    if (bound) return p.id === bound && ['selected','verified'].includes(current.status);
    return current.current;
  }

  async function reserve(tx: Tx, account: string, claim?: string, singleOperator?: string) {
    await lock(tx, account);
    const selected = await tx.sandbox_payment_steps.findFirst({
      where: { account, result: 'selected' }, orderBy: { revision: 'desc' },
    });
    const p = profiles.find(row => row.id === selected?.connection && row.account === account);
    if (!p || !(await state(tx, p)).current) throw mismatch();
    if (p.stripe) {
      if (!claim) throw mismatch();
      await p.stripe.validate(tx,claim);
      await p.stripe.checkAllocation(tx);
      if (singleOperator) {
        if (!p.stripe.singleOperator(singleOperator,claim)) throw mismatch();

        await tx.audit_events.create({data:{
          entity:'sandbox_operator', entity_id:claim, actor:p.id, action:'STRIPE_SINGLE_OPERATOR',
          employee_id:singleOperator, employee_role:'finance',
        }});
      }
      if (!(await p.stripe.report(tx)).enabled) throw mismatch();
    }
    routes.resolve(account, p.id, 'payout');
    return p.id;
  }

  function resolve(account: string, id: string | null, operation: Operation): ClaimRoute {
    const p = profiles.find(row => row.id === id && row.account === account);
    if (!p) throw mismatch();
    const client = routes.resolve(account, id, operation);
    const check = async () => {
      const { status } = await db.$transaction(tx => state(tx, p), { isolationLevel: 'RepeatableRead' });
      if (!['selected', 'verified'].includes(status)) throw mismatch();
    };
    return {
      kind: client.kind,
      async availableCents() { await check(); return client.availableCents(); },
      async lookup(payment) { await check(); return client.lookup(payment); },
      async sendLeg(payment,approval) {
        await check();
        if (!client.sendLeg) throw mismatch();
        return client.sendLeg(payment,approval);
      },
      async submit(payment) { await check(); return client.submit(payment); },
    };
  }
  // Project only an owner onto already visible claims. No provider calls or configuration data.
  async function pendingOwner(tx: Tx, account: string) {
    const routes: PaymentRouteState[] = [];
    for (const p of profiles.filter(p => p.account === account)) {
      const { current, status } = await state(tx, p);
      routes.push({ account, provider: p.provider, capabilities: p.capabilities,
        available: p.enabled() === true, current, status: PaymentSetupBoard.element.shape.status.parse(status),
        stripe: p.stripe?.routing });
    }
    return (claim: string) => {
      const hold = paymentBlocker(routes, account, claim);
      return hold ? (hold.finance ? 'Finance' as const : 'Integration' as const) : undefined;
    };
  }
  // Only the isolated registry fixtures support a group. A Stripe grant
  // covers a specific claim and cannot be reused for a Finance selection.
  async function runDestination(tx: Tx, account: string, connection: string, revision?: number) {
    const p = profiles.find(row => row.account === account && row.id === connection);
    if (!p?.fixtureRuns || p.stripe) throw mismatch();
    await lock(tx, account);
    const current = await state(tx, p);
    if (revision !== undefined
      ? !current.current || current.revision !== revision
      : !['selected', 'verified'].includes(current.status)) throw mismatch();
    routes.resolve(account, connection, 'payout');
    return p.destination;
  }
  function allocation(account:string, connection:string, claim:string) {
    const p = profiles.find(row => row.id === connection && row.account === account);
    if (!p || (p.stripe && p.stripe.routing.claim !== claim)) throw mismatch();
    return {adapter:p.provider, organization:p.organization, group:p.stripe?.allocation.group ?? provisionedGroup,
      payer:p.stripe?.allocation.payer};
  }
  return { kind: 'stored-payment-routes' as const, allocation, monitorFunding, runDestination, pendingOwner, access, ...(assistant ? { diagnose } : {}), solo, reserve, resolve, close: () => db.$disconnect() };
}
export type StoredPaymentRoutes = ReturnType<typeof paymentSetup>;
