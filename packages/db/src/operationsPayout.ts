import { payerRefresh, type Deposit } from './payerRefresh.js';
import { lockPayer, readPosition, transferCount } from './payerPosition.js';
import { createHash } from 'node:crypto';
import { RecipientTransferRejected, coverageLookup } from '@rez-claims/domain';
import { enrollmentEvidence } from './employerEvidence.js';
import { CanonicalClaim, LocalReview, type OperationsGrant, type PaymentSetupBoard } from '@rez-claims/contracts';
import type { LegApproval, BankPort, BankRecord, Payout } from '@rez-claims/domain';
import type { PrismaClient, Prisma } from './generated/prisma/client.js';

type Status = NonNullable<PaymentSetupBoard[number]['stripe']>;
type Stage = Status['events'][number]['stage'];
type Receipt = { id: string; status: 'pending' | 'in_transit' | 'paid' | 'failed' | 'canceled' };
type Event = { stage: Stage; reference: string | null; recorded: Date };
export type OperationsGateway = {
  offline?: true;
  readDeposit?(id:string,reference:string,cents:number): Promise<Deposit>;
  lookupFunding?(id:string, cents:number): Promise<string|undefined>;
  fund(cents: number,refresh?:{id:string;cash:number;correctRejected?:true}): Promise<string>;
  bank: BankPort & {submit(payment:Payout,retry?:true):Promise<BankRecord>};
  payout: {
    funds(): Promise<number>;
    lookup(transfer: string): Promise<Receipt | null>;
    submit(transfer: string): Promise<Receipt>;
  };
};

const mismatch = () => Error('BANK_MISMATCH');
export function operationsPayout(
  db: PrismaClient,
  grant: OperationsGrant,
  connection: string,
  reference: string,
  gateway: OperationsGateway,
  fixture: (batch:string, connection:string)=>boolean,
) {
  const { claim, batch, amount, schedule, billingNpi } = grant;
  const instruction = Object.freeze({ clientReference: reference, amountCents: amount });
  let checked = false;
  let sample: {cash:number;observed:number;transfers:number} | undefined;
  const policy = grant.fundingPolicy ?? {
    initial:0, target:0, threshold:0, formula:'shortfall' as const, maxAgeMs:120000,
    noticeMs:0, recipients:['finance'], approvals:1,
  };

  const platform = createHash('sha256').update(grant.platform).digest('hex');
  const { organization, group, payer, fundingCents } = grant;
  const refresh = payerRefresh(grant,platform,connection,fixture);
  type Tx = Prisma.TransactionClient;
  const effective = (tx:Tx) => refresh ? refresh.effective(tx) : policy;
  async function isBound(tx: Tx) {
    const match = await tx.$queryRaw<unknown[]>`
      SELECT 1 FROM sandbox_payer_batches b JOIN sandbox_payer_accounts a USING(platform_hash)
      WHERE b.batch=${batch}::uuid AND a.platform_hash=${platform}
        AND a.organization=${organization} AND a.employer_group=${group} AND a.payer=${payer}`;
    return match.length === 1;
  }
  async function checkOwner(tx:Tx) {
    if (!await isBound(tx)) throw mismatch();
  }
  async function bind(tx: Tx) {
    await tx.$executeRaw`INSERT INTO sandbox_payer_accounts(platform_hash,organization,employer_group,payer)
      VALUES (${platform},${organization},${group},${payer}) ON CONFLICT DO NOTHING`;
    await tx.$executeRaw`INSERT INTO sandbox_payer_batches(batch,platform_hash)
      VALUES (${batch}::uuid,${platform}) ON CONFLICT DO NOTHING`;
    await checkOwner(tx);
  }
  const funding = (tx: Tx) => tx.$queryRaw<
    { stage: 'confirmed' | 'requested'; reference: string | null }[]
  >`
    SELECT stage, reference FROM sandbox_funding_events WHERE claim_id=${claim}::uuid
      AND connection=${connection}::uuid ORDER BY stage`;
  const requests = (tx: Tx) => tx.$queryRaw<{shortfall: bigint; audit:string; employee:string; at:Date}[]>`
    SELECT r.shortfall,r.audit,a.employee_id AS employee,a.at FROM sandbox_funding_requests r
      JOIN audit_events a ON a.id=r.audit AND a.entity_id=r.claim_id
      WHERE r.claim_id=${claim}::uuid AND r.connection=${connection}::uuid
      AND a.action='PAYER_FUNDING_REQUESTED' AND a.employee_role='finance' AND a.employee_id IS NOT NULL`;
  async function prepare(tx: Tx, employee: string, cents: number) {
    await lockPayer(tx,platform);
    const position = sample && await readPosition(tx,platform,sample,await effective(tx),amount,fixture);
    if (refresh) throw mismatch();
    const [request] = await requests(tx);
    if (!position?.fresh || !position.shortage || position.pending || !request ||
        (policy.approvals > 1 && request.employee === employee.toLowerCase())) throw mismatch();
    const row = await validate(tx, claim);
    const approvals = await tx.audit_events.findMany({
      where: { entity: 'local_claim', entity_id: claim, action: 'APPROVE' },
    });
    if (
      !grant.authorized ||
      !fundingCents ||
      cents !== fundingCents ||
      row.claim_state !== 'APPROVED' ||
      row.payment_state !== 'NONE' ||
      row.payment_connection ||
      approvals.length !== 1 ||
      !approvals[0]?.employee_id ||
      approvals[0].employee_role !== 'reviewer' ||
      (approvals[0].employee_id.toLowerCase() === employee.toLowerCase() && employee !== grant.sandboxOperator) ||
      (await funding(tx)).length
    )
      throw mismatch();
    await logFunding(tx, employee, cents, null);
  }
  async function logFunding(tx: Tx, employee: string, cents: number, ref: string | null) {
    const stage = ref ? 'confirmed' : 'requested';
    await tx.$executeRaw`INSERT INTO sandbox_funding_events(claim_id,connection,stage,cents,employee,reference)
      VALUES (${claim}::uuid,${connection}::uuid,${stage},${cents},${employee}::uuid,${ref})`;
    await tx.audit_events.create({
      data: {
        entity: 'local_claim',
        entity_id: claim,
        employee_id: employee,
        employee_role: 'finance',
        actor: 'sandbox finance',
        action: 'STRIPE_TEST_FUNDING_' + stage.toUpperCase(),
      },
    });
  }
  async function validate(tx: Prisma.TransactionClient, id: string, reserved = false) {
    await checkOwner(tx);
    if (id !== claim) throw mismatch();
    const row = await tx.local_claims.findUniqueOrThrow({ where: { id } });
    // A dated employer conflict cannot be overridden by a UI filter.
    // Local comparison data alone never grants a payment route.
    const enrollment = await enrollmentEvidence(tx);
    const original = CanonicalClaim.safeParse(row.canonical).data;
    if (!original || !enrollment || !row.person_id) throw mismatch();
    const employer = coverageLookup(enrollment.map(r => r.change))({
      personId: row.person_id, dates: original.lines.map(line => line.serviceDate),
    });
    if ('group' in employer && employer.group !== group) throw mismatch();
    const review = LocalReview.parse(row.review);
    if (
      row.batch_id !== batch ||
      row.escalated ||
      row.reasons.length ||
      !['professional', 'facility'].includes(row.scenario) ||
      (row.canonical as { billingNpi?: string })?.billingNpi !== billingNpi ||
      !review.eligible ||
      review.schedule !== schedule ||
      review.total !== amount ||
      !review.evidence?.length ||
      !review.evidence.every(
        (e) => e.providerListed && e.covered && e.employerActive && e.engaged && e.raleigh,
      ) ||
      !review.lines.length ||
      review.lines.some((l) => !l.entryId || l.hold || l.paid == null) ||
      review.lines.reduce((n, l) => n + (l.paid ?? 0), 0) !== amount ||
      (reserved && row.payment_connection !== connection)
    )
      throw mismatch();
    return row;
  }

  const history = (tx: Prisma.TransactionClient) => tx.$queryRaw<Event[]>`
    SELECT stage,reference,recorded FROM sandbox_payout_events
    WHERE claim_id=${claim}::uuid AND connection=${connection}::uuid ORDER BY recorded,stage`;

  type Recovery = {stage:'rejected'|'retrying'|'retry_rejected'; request_id:string|null};
  async function recovery(tx:Tx, events:Event[]) {
    if (events.length!==1 || events[0]?.stage!=='sending') return;
    const rows=await tx.$queryRaw<Recovery[]>`
      SELECT stage,request_id FROM sandbox_transfer_recovery
      WHERE claim_id=${claim}::uuid AND connection=${connection}::uuid`;
    const first=rows.find(r=>r.stage==='rejected');
    if (first?.request_id) {
      const second=rows.find(r=>r.stage==='retry_rejected');
      return {stage:second?.stage ?? rows.find(r=>r.stage==='retrying')?.stage ?? first.stage,
        request:second?.request_id ?? first.request_id};
    }
    // Historical requests need independently matched Workbench evidence from the host.
    const proof=grant.rejectedTransfer;
    if (!proof || rows.length || proof.platform!==grant.platform || proof.destination!==grant.account ||
        proof.group!=='operations-'+reference || proof.cents!==amount) return;
    const elapsed=Date.parse(proof.observed)-events[0].recorded.getTime();
    if (elapsed < -1000 || elapsed > 60000 || Date.parse(proof.observed)>Date.now()) return;
    return {stage:'review' as const, request:proof.request};
  }

  async function appendRecovery(tx:Tx, stage:Recovery['stage'], request:string|null,
      source:'stripe_response'|'finance'|'host_log', approval:LegApproval) {
    await tx.$executeRaw`INSERT INTO sandbox_transfer_recovery(claim_id,connection,stage,request_id,source)
      VALUES (${claim}::uuid,${connection}::uuid,${stage},${request},${source})`;
    await tx.audit_events.create({data:{entity:'local_claim',entity_id:claim,
      action:'STRIPE_TEST_TRANSFER_'+stage.toUpperCase(), actor:source==='stripe_response'?'Stripe sandbox':'Finance',
      employee_id:approval.employeeId,employee_role:'finance'}});
  }

  async function captureRejection(error:RecipientTransferRejected, approval:LegApproval) {
    await db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT 1 FROM local_bank_dispatch WHERE claim_id=${claim}::uuid FOR UPDATE`;
      const events=await history(tx);
      if (events.length!==1 || events[0]?.stage!=='sending') throw mismatch();
      await appendRecovery(tx,approval.leg==='retry_transfer'?'retry_rejected':'rejected',
        error.requestId,'stripe_response',approval);
    });
  }

  async function record(stage: Stage, ref: string | null = null, approval?:LegApproval) {
    return db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM local_bank_dispatch WHERE claim_id=${claim}::uuid FOR UPDATE`;
      const dispatch = await tx.local_bank_dispatch.findUniqueOrThrow({
        where: { claim_id: claim },
      });
      if (dispatch.amount !== amount) throw mismatch();
      if (stage === 'sending' || stage === 'paying') {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${batch}, 1750))`;
        if (!approval || !await approval.active()) throw mismatch();
        const review=approval.leg==='review_rejection';
        const retry=approval.leg==='retry_transfer';
        if (stage==='paying' ? approval.leg!=='payout' : !(review || retry || approval.leg==='transfer')) throw mismatch();
        if (stage === 'sending' && !review) await checkAllocation(tx,true);
        const current = await validate(tx, claim, true);
        if (
          !grant.authorized ||
          dispatch.outcome ||
          current.version !== dispatch.version ||
          current.payment_state !== 'RESERVED' ||
          current.claim_state !== 'APPROVED'
        )
          throw mismatch();
        const latest = await tx.sandbox_payment_steps.findFirst({
          where: { connection },
          orderBy: { revision: 'desc' },
        });
        if (latest?.result !== 'selected') throw mismatch();
        if (review || retry) {
          const proof=await recovery(tx,await history(tx));
          if (!proof || proof.stage!==(review?'review':'rejected')) throw mismatch();
          await appendRecovery(tx,review?'rejected':'retrying',review?proof.request:null,
            review?'host_log':'finance',approval);
          return;
        }
      }
      const events = await history(tx);
      const prior = events.find((e) => e.stage === stage);
      if (events.some((e) => e.stage === 'failed' || e.stage === 'canceled')) throw mismatch();
      if (prior) {
        if (prior.reference !== ref || !ref) throw mismatch();
        return;
      }
      if (
        ref?.startsWith('po_') &&
        events.some((e) => e.reference?.startsWith('po_') && e.reference !== ref)
      )
        throw mismatch();
      if (events.some((e) => e.stage === 'paid') && !['failed', 'canceled'].includes(stage))
        throw mismatch();
      if (stage === 'paying' && !events.some((e) => e.stage === 'transferred')) throw mismatch();
      await tx.$executeRaw`INSERT INTO sandbox_payout_events(claim_id,connection,stage,reference)
        VALUES (${claim}::uuid,${connection}::uuid,${stage},${ref})`;
      await tx.audit_events.create({
        data: {
          entity: 'local_claim',
          entity_id: claim,
          action: 'STRIPE_TEST_' + stage.toUpperCase(),
          actor: 'Stripe sandbox',
          ...(approval && {employee_id:approval.employeeId,employee_role:'finance'}),
        },
      });
    });
  }

  async function refreshCash() {
    sample = undefined;
    const observed = Date.now();
    const transfers = await transferCount(db,platform);
    const cash = await gateway.bank.availableCents();
    if (!Number.isSafeInteger(cash) || cash < 0) throw mismatch();
    sample = {cash,observed,transfers};
    return cash;
  }

  async function availableCents() {
    sample = undefined;
    await checkOwner(db);
    await gateway.payout.funds();
    return refreshCash();
  }

  async function checkAllocation(tx: Tx, reserved = false) {
    await lockPayer(tx,platform);
    const position = sample && await readPosition(tx,platform,sample,await effective(tx),reserved ? 0 : amount,fixture);
    if ((!reserved && grant.sandboxOperator && !checked) || !position || position.available === null || position.shortage || position.pending ||
        (reserved && position.reserved < amount) || (await funding(tx))[0]?.stage === 'requested')
      throw Error('AWAITING_FUNDS');
  }

  async function observe(payment: Payout, issue?:LegApproval): Promise<BankRecord | null> {
    if (payment.amountCents !== amount || payment.clientReference !== claim) throw mismatch();
    const row = await validate(db, claim, true);
    const dispatch = await db.local_bank_dispatch.findUnique({ where: { claim_id: claim } });
    if (issue && !grant.authorized) throw mismatch();
    const events = await history(db);
    if (events.some((e) => e.stage === 'failed' || e.stage === 'canceled')) throw mismatch();
    const ready = () => {
      if (
        !grant.authorized ||
        !dispatch ||
        dispatch.version !== row.version ||
        dispatch.amount !== amount ||
        dispatch.outcome ||
        row.payment_state !== 'RESERVED' ||
        row.claim_state !== 'APPROVED'
      )
        throw mismatch();
    };
    const result = (state: 'ACCEPTED' | 'SETTLED'): BankRecord => ({
      ...payment,
      bankReference: reference,
      state,
    });
    // Recheck the platform scope before interpreting lookup results after a restart.
    await refreshCash();
    let transfer = await gateway.bank.lookup(instruction);
    if (!transfer) {
      // A negative lookup is diagnostic only. It never resets a signed dispatch.
      const retry=issue?.leg==='retry_transfer';
      if (issue?.leg==='review_rejection') {
        ready();
        await record('sending',null,issue);
        sample=undefined;
        return null;
      }
      if (!retry && events.length === 1 && events[0]?.stage === 'sending') throw Error('TRANSFER_NOT_LOCATED');
      if (!retry && events.length) throw Error('BANK_OUTCOME_UNKNOWN');
      if (!issue) return null;
      ready();
      if ((await funding(db))[0]?.stage === 'requested') throw Error('BANK_OUTCOME_UNKNOWN');
      if ((await availableCents()) < amount) throw Error('AWAITING_FUNDS');
      await record('sending',null,issue);
      sample = undefined;
      try {
        transfer = await gateway.bank.submit(instruction,retry?true:undefined);
      } catch (error) {
        if (!(error instanceof RecipientTransferRejected)) throw error;
        await captureRejection(error,issue);
        return null;
      }
    }
    else if (issue && issue.leg!=='payout') throw mismatch();
    if (!dispatch) return result('ACCEPTED'); // Existing unmatched authorization hold.
    const id = transfer.bankReference;
    if (!(await history(db)).some((e) => e.stage === 'sending')) throw mismatch();

    await record('transferred', id);
    // A balance read failure must never turn a successful transfer into a retry.
    await refreshCash().catch(() => undefined);
    if (issue && issue.leg!=='payout') return null;
    let payout = await gateway.payout.lookup(id);
    if (!payout && issue) {
      ready();
      if ((await gateway.payout.funds()) < amount) throw Error('AWAITING_FUNDS');
      await record('paying',null,issue);
      payout = await gateway.payout.submit(id);
    }
    if (!payout) return null;
    if (!(await history(db)).some((e) => e.stage === 'paying')) throw mismatch();
    await record(payout.status, payout.id);
    if (payout.status === 'failed' || payout.status === 'canceled')
      throw Error('BANK_OUTCOME_UNKNOWN');
    return result(payout.status === 'paid' ? 'SETTLED' : 'ACCEPTED');
  }
  return {
    routing: { claim, enabled: grant.authorized },
    allocation: { group, payer },
    // Independent observation. Never prime the manual balance/authorization cache.
    monitor: refresh && grant.authorized ? {
      async read() {
        const observed = Date.now();
        const stamp = await refresh.watermark(db);
        const transfers = await transferCount(db, platform);
        const last = await refresh.latest(db);
        if (last && !gateway.readDeposit) throw mismatch();
        const posting = last && await gateway.readDeposit!(last.id,last.reference,Number(last.cents));
        const cash = await gateway.bank.availableCents();
        if (!Number.isSafeInteger(cash) || cash < 0) throw mismatch();
        return {stamp, posting, last, balance:{cash,observed,transfers}};
      },
      async apply(tx: Tx, result: {stamp:string;posting?:Deposit|undefined;last?:{id:string}|undefined;
          balance:{cash:number;observed:number;transfers:number}}) {
        await lockPayer(tx,platform);
        if (result.stamp!==await refresh.watermark(tx)) return false;
        if (result.last && result.posting)
          await refresh.reconcile(tx,null,result.last.id,result.posting);
        return refresh.assess(tx,null,result.balance);
      },
    } : undefined,
    singleOperator: (employee: string, id = claim) =>
      grant.authorized && id === claim && !!employee && employee === grant.sandboxOperator,
    async readiness() {
      // Read-only setup evidence must never arm a reservation or funding command.
      await gateway.payout.funds();
      const cents = await gateway.bank.availableCents();
      if (!Number.isSafeInteger(cents) || cents < 0) throw mismatch();
      return cents;
    },
    checkRoute: (tx: Tx) => validate(tx, claim),
    async checkBalance() {
      checked = false;
      let recovered;
      let posting;
      if (refresh && gateway.readDeposit) {
        const last = await refresh.latest(db);
        if (last) posting = {id:last.id,entry:await gateway.readDeposit(last.id,last.reference,Number(last.cents))};
      }
      if (refresh && gateway.lookupFunding) {
        const pending = await db.$transaction(tx=>refresh.report(tx));
        if (pending.open?.sending) {
          const {id,cents} = pending.open;
          const ref = await gateway.lookupFunding(id,cents);
          if (ref && gateway.readDeposit) {
            recovered = {id,ref};
            posting = {id,entry:await gateway.readDeposit(id,ref,cents)};
          }
        }
      }
      await availableCents();
      checked = true;
      if (!sample) throw mismatch();
      return {...sample,...(recovered && {recovered}),...(posting && {posting})};
    },
    async evaluateRefresh(tx:Tx,employee:string,observation:NonNullable<typeof sample> & {recovered?:{id:string;ref:string};posting?:{id:string;entry:Deposit}},
      confirmation?:{request:string;cents:number}) {
      if (!refresh) {
        if (confirmation) throw mismatch();
        return;
      }
      await validate(tx,claim);
      if (confirmation && !gateway.readDeposit) throw mismatch();
      if (observation.recovered) {
        await refresh.confirm(tx,employee,observation.recovered.id,observation.recovered.ref);
      }
      if (observation.posting)
        await refresh.reconcile(tx,employee,observation.posting.id,observation.posting.entry);
      if (observation.recovered) return;
      await refresh.assess(tx,employee,observation,confirmation);
    },
    async completeRefresh(employee:string,cmd:{request:string;cents:number;correctRejected?:true|undefined},cash:number) {
      if (!refresh || !gateway.readDeposit) throw mismatch();
      sample = undefined;
      const ref = await gateway.fund(cmd.cents,{id:cmd.request,cash,...(cmd.correctRejected && {correctRejected:true as const})});
      const entry = await gateway.readDeposit(cmd.request,ref,cmd.cents);
      await db.$transaction(async tx=>{
        await refresh.confirm(tx,employee,cmd.request,ref);
        await refresh.reconcile(tx,employee,cmd.request,entry);
      });
      await availableCents();
      checked = true;
    },
    async savePolicy(tx:Tx,employee:string,cmd:Parameters<NonNullable<typeof refresh>['save']>[2]) {
      if (!refresh) throw mismatch();
      await checkOwner(tx);
      await refresh.save(tx,employee,cmd);
      checked=false;
      sample=undefined;
    },
    checkAllocation,
    bind,
    validate,
    prepare,
    async requestFunding(tx: Tx, employee: string, cents: number, observed: NonNullable<typeof sample>) {
      await lockPayer(tx,platform);
      if (refresh) throw mismatch();
      const position = await readPosition(tx,platform,observed,await effective(tx),amount,fixture);
      const available = position?.available;
      if (available == null || position?.pending) throw mismatch();
      const row = await validate(tx, claim);
      if (row.claim_state !== 'APPROVED' || row.payment_state !== 'NONE' || row.payment_connection ||
          !Number.isSafeInteger(available) || available < 0 || amount - available !== cents ||
          (await funding(tx)).length || (await requests(tx)).length) throw mismatch();
      const audit = await tx.audit_events.create({ data: {
        entity: 'local_claim', entity_id: claim, employee_id: employee, employee_role: 'finance',
        actor: 'sandbox finance', action: 'PAYER_FUNDING_REQUESTED',
      }});
      await tx.$executeRaw`INSERT INTO sandbox_funding_requests(claim_id,connection,available,shortfall,audit)
        VALUES (${claim}::uuid,${connection}::uuid,${available},${cents},${audit.id}::uuid)`;
    },
    async requestEvidence(correction?:{request:string;cents:number}) {
      if (correction && (!gateway.lookupFunding ||
          await gateway.lookupFunding(correction.request,correction.cents))) throw mismatch();
      await availableCents();
      if (!sample) throw mismatch();
      return sample;
    },
    async checkShortfall() {
      await availableCents();
    },
    async fund(employee: string, cents: number) {
      sample = undefined;
      const ref = await gateway.fund(cents);
      await db.$transaction((tx) => logFunding(tx, employee, cents, ref));
      await availableCents();
      checked = true;
    },
    async report(tx: Prisma.TransactionClient, viewer?: string, monitor?: NonNullable<Status['refresh']>['monitor']): Promise<Status> {
      const row = await tx.local_claims.findUniqueOrThrow({ where: { id: claim } });
      const event = (await funding(tx))[0];
      const request = (await requests(tx))[0];
      const events=await history(tx);
      const proof=await recovery(tx,events);
      const evidence = !grant.sandboxOperator || checked ? sample : undefined;
      const position = evidence && await readPosition(tx,platform,evidence,await effective(tx),
        row.payment_connection || row.claim_state !== 'APPROVED' ? 0 : amount,fixture);
      return {
        payer,
        platformSuffix: grant.platform.slice(-4),
        fundingCents: fundingCents ?? null,
        ...(refresh && row && await isBound(tx) ? {refresh:{...await refresh.report(tx,viewer),...(monitor && {monitor})}} : {}),
        ...(request ? {
          requestedShortfall: Number(request.shortfall),
          requestRecord: {
            id:request.audit, due:new Date(request.at.getTime()+policy.noticeMs).toISOString(),
            recipients:policy.recipients, needsSecond:policy.approvals > 1 && request.employee === viewer?.toLowerCase(),
          },
        } : {}),
        fundingState: event?.stage ?? 'none',
        fundingRef: event?.reference ? 'pi_…' + event.reference.slice(-4) : null,
        offline: gateway.offline === true,
        claim,
        schedule,
        amount,
        available: position?.available ?? null,
        ...(position && evidence && {position:{...position,observed:new Date(evidence.observed).toISOString(),expires:new Date(evidence.observed + policy.maxAgeMs).toISOString()}}),
        enabled: grant.authorized,
        bound: row.payment_connection === connection,
        providerSuffix: billingNpi.slice(-4),
        recipient: grant.account.slice(-4),
        ...(proof && {recovery:{stage:proof.stage,request:'req_…'+proof.request.slice(-4)}}),
        events: events.map((e) => ({
          stage: e.stage,
          at: e.recorded.toISOString(),
          reference: e.reference ? e.reference.slice(0, 3) + '…' + e.reference.slice(-4) : null,
        })),
      };
    },
    adapter: {
      kind: 'stripe-connect-test' as const,
      availableCents,
      lookup: (payment: Payout) => observe(payment),
      sendLeg: (payment:Payout, approval:LegApproval) => observe(payment,approval),
      async submit():Promise<never> { throw Error('BANK_AUTHORIZATION_MISSING'); },
    },
  };
}
