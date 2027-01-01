import type { PaymentSetupCommand, OperationsGrant, PaymentSetupBoard } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';
import { lockPayer, readPosition } from './payerPosition.js';

type Tx = Prisma.TransactionClient;
type Observation = {cash:number; observed:number; transfers:number};
export type Deposit = {posting:string;net:number;fee:number;refunded:number;cleared:boolean;disputed:boolean};
type Open = { sent:Date|null; legacyAttempt:Date|null; corrected:boolean; claim:string; available:bigint; id:string; cents:bigint; sending:boolean; connection:string; same:boolean; at:Date; actor:string|null };
type Refresh = NonNullable<NonNullable<PaymentSetupBoard[number]['stripe']>['refresh']>;
const changed = () => Error('BANK_MISMATCH');

// The standing policy creates internal requests only. A separate Finance command
// confirms one immutable request against a new observation before calling the bank.
export function payerRefresh(grant:OperationsGrant, platform:string, connection:string,
  fixture:(batch:string, connection:string)=>boolean) {
  const policy = grant.fundingPolicy;
  if (!policy) return;
  async function effective(tx:Tx) {
    const [saved] = await tx.$queryRaw<{target:number; threshold:number; reserve:number; revision:number}[]>`
      SELECT target,threshold,reserve,revision FROM sandbox_finance_policy
      WHERE platform_hash=${platform} ORDER BY revision DESC LIMIT 1`;
    return {...policy!, ...(saved ?? {reserve:0, revision:0})};
  }
  async function current(tx:Tx, snapshot:string) {
    const rows = await tx.$queryRaw<Open[]>`
      SELECT r.id,r.cents,r.connection,r.claim_id AS claim,r.available,
        (SELECT s.at FROM sandbox_refresh_events e JOIN audit_events s ON s.id=e.audit
          WHERE e.request=r.id AND e.stage='sending') AS sent,
        (SELECT t.at FROM audit_events t WHERE t.entity='payer_refresh' AND t.entity_id=r.id
          AND t.action='PAYER_REFRESH_PARAMETER_CORRECTED') AS "legacyAttempt",
        EXISTS(SELECT FROM audit_events t WHERE t.entity='payer_refresh' AND t.entity_id=r.id
          AND t.action='PAYER_REFRESH_DYNAMIC_METHODS') AS corrected,
        r.policy=${snapshot}::jsonb AS same,a.at,a.employee_id AS actor,
        EXISTS(SELECT FROM sandbox_refresh_events e WHERE e.request=r.id AND e.stage='sending') AS sending
      FROM sandbox_payer_refresh r JOIN audit_events a ON a.id=r.audit
      WHERE r.platform_hash=${platform} AND NOT EXISTS
        (SELECT FROM sandbox_refresh_events e WHERE e.request=r.id AND e.stage<>'sending') LIMIT 2`;
    if (rows.length > 1) throw changed();
    return rows[0];
  }
  async function audit(tx:Tx, employee:string|null, action:string) {
    const result = await tx.audit_events.create({data:{
      entity:'payment_connection',entity_id:connection,employee_id:employee,employee_role:employee ? 'finance' : null,
      actor:employee ? 'sandbox finance' : 'funding monitor',action:'PAYER_REFRESH_'+action.toUpperCase(),
    }});
    return result.id;
  }
  async function record(tx:Tx,employee:string|null,id:string,stage:'sending'|'confirmed'|'superseded',ref:string|null=null) {
    const event = await audit(tx,employee,stage);
    await tx.$executeRaw`INSERT INTO sandbox_refresh_events(request,stage,reference,audit)
      VALUES (${id}::uuid,${stage},${ref},${event}::uuid)`;
  }
  async function latest(tx:Tx) {
    const [row] = await tx.$queryRaw<{id:string;reference:string;cents:bigint}[]>`
      SELECT r.id,e.reference,r.cents FROM sandbox_refresh_events e JOIN sandbox_payer_refresh r ON r.id=e.request
      JOIN audit_events a ON a.id=e.audit WHERE r.platform_hash=${platform} AND e.stage='confirmed'
      ORDER BY a.at DESC LIMIT 1`;
    return row;
  }
  async function proof(tx:Tx,id:string) {
    const [entry] = await tx.$queryRaw<Deposit[]>`
      SELECT posting,net,fee,refunded,cleared,disputed FROM sandbox_deposit_evidence
      WHERE request=${id}::uuid ORDER BY seq DESC LIMIT 1`;
    return entry;
  }
  function correction(row:Open,viewer?:string) {
    const proof=grant.rejectedRefresh;
    if (!proof || !row.sending || row.corrected || !row.sent || row.claim!==grant.claim ||
        !viewer || viewer!==grant.sandboxOperator || policy?.approvals!==1 ||
        proof.request!==row.id || proof.cents!==Number(row.cents)) return false;
    // Earlier builds tried to reuse the original key. Require separate proof
    // Stripe rejected that submission before authorizing the corrected key.
    if (row.legacyAttempt) {
      if (!proof.keyConflictAt || Math.abs(Date.parse(proof.keyConflictAt)-row.legacyAttempt.getTime())>=60000)
        return false;
    } else if (proof.keyConflictAt) return false;
    const age=Date.now()-row.sent.getTime();
    return age>=0 && age<20*3600000 && Math.abs(Date.parse(proof.observed)-row.sent.getTime())<60000;
  }
  function canFund(row:Open,viewer?:string) {
    return !!viewer && (row.actor!==null || (policy!.approvals===1 && viewer===grant.sandboxOperator)) && grant.authorized && row.same && row.connection===connection &&
      (!row.sending || correction(row,viewer)) && (row.actor!==viewer.toLowerCase() ||
        (policy!.approvals===1 && viewer===grant.sandboxOperator)) &&
      Number(row.cents)>=50 && Number(row.cents)<=(policy!.sandboxLimit ?? 0);
  }
  return {
    latest, effective,
    async save(tx:Tx,employee:string,cmd:Extract<PaymentSetupCommand,{action:'set_funding_policy'}>) {
      await lockPayer(tx,platform);
      const before = await effective(tx);
      if (cmd.group!==grant.group || before.formula!=='restore' || before.revision!==cmd.policyRevision ||
          (before.target===cmd.target && before.threshold===cmd.threshold && before.reserve===cmd.reserve))
        throw changed();
      const prior = await current(tx,JSON.stringify(before));
      if (prior?.sending || (prior && prior.connection!==connection)) throw changed();
      if (prior) await record(tx,employee,prior.id,'superseded');
      const id = await audit(tx,employee,'policy_updated');
      await tx.$executeRaw`INSERT INTO sandbox_finance_policy(platform_hash,revision,target,threshold,reserve,audit)
        VALUES (${platform},${before.revision+1},${cmd.target},${cmd.threshold},${cmd.reserve},${id}::uuid)`;
    },
    async watermark(tx:Tx) {
      const [counts] = await tx.$queryRaw<{stamp:string}[]>`
        SELECT concat(count(DISTINCT r.id), '/', count(DISTINCT e.audit), '/', count(DISTINCT d.audit)) AS stamp
        FROM sandbox_payer_refresh r
        LEFT JOIN sandbox_refresh_events e ON e.request=r.id
        LEFT JOIN sandbox_deposit_evidence d ON d.request=r.id
        WHERE r.platform_hash=${platform}`;
      if (!counts) throw changed();
      return counts.stamp+'/'+(await effective(tx)).revision;
    },
    async reconcile(tx:Tx,employee:string|null,id:string,entry:Deposit) {
      await lockPayer(tx,platform);
      const last = await latest(tx);
      if (!last || last.id!==id || Number(last.cents)!==entry.net+entry.fee) throw changed();
      const previous = await proof(tx,id);
      if (previous) {
        if (previous.posting!==entry.posting || previous.net!==entry.net || previous.fee!==entry.fee ||
          previous.refunded>entry.refunded || (previous.cleared && !entry.cleared)) throw changed();
        if (previous.refunded===entry.refunded && previous.cleared===entry.cleared &&
            previous.disputed===entry.disputed) return;
      }
      const event = await audit(tx,employee,entry.disputed?'disputed':entry.refunded?'refunded':
        entry.cleared?'cleared':'pending');
      await tx.$executeRaw`INSERT INTO sandbox_deposit_evidence
        (request,posting,net,fee,refunded,cleared,disputed,audit) VALUES
        (${id}::uuid,${entry.posting},${entry.net},${entry.fee},${entry.refunded},
         ${entry.cleared},${entry.disputed},${event}::uuid)`;
    },
    async assess(tx:Tx,employee:string|null,sample:Observation,confirm?:{request:string;cents:number;correctRejected?:true}) {
      await lockPayer(tx,platform);
      const claim = await tx.local_claims.findUniqueOrThrow({where:{id:grant.claim}});
      const demand = claim.claim_state==='APPROVED' && !claim.payment_connection ? grant.amount : 0;
      const policy = await effective(tx);
      const snapshot = JSON.stringify(policy.revision ? policy : grant.fundingPolicy);
      const prior = await current(tx,snapshot);
      if (employee===null && confirm) throw changed();
      const retry=confirm?.correctRejected;
      if (retry && (!prior || !correction(prior,employee ?? undefined) || !demand)) throw changed();
      const result = await readPosition(tx,platform,sample,policy,demand,fixture,retry ? prior?.id : undefined);
      if (!result || result.available===null || result.request===null || (prior?.sending && !retry) ||
          (prior && prior.connection!==connection)) {
        if (confirm) throw changed();
        return false;
      }
      if (confirm) {
        if (!employee || !prior || prior.id!==confirm.request || Number(prior.cents)!==confirm.cents ||
            result.request!==confirm.cents || !canFund(prior,employee)) throw changed();
        if (retry) {
          if (result.available!==Number(prior.available) || result.pending!==0) throw changed();
          // Consume once under the payer lock, even if the next network response is lost.
          await tx.audit_events.create({data:{entity:'payer_refresh',entity_id:prior.id,
            employee_id:employee,employee_role:'finance',actor:'sandbox finance',
            action:'PAYER_REFRESH_DYNAMIC_METHODS'}});
        } else await record(tx,employee,prior.id,'sending');
        return;
      }
      // A monitor never supplies the first human approval. A manual balance
      // check replaces an automated proposal when two employees are required.
      const needsPreparer = prior?.actor===null && employee!==null && (policy.approvals>1 || !grant.sandboxOperator);
      if (prior && prior.same && Number(prior.cents)===result.request && !needsPreparer) return true;
      if (prior) await record(tx,employee,prior.id,'superseded');
      if (!result.request) return true;
      const id = await audit(tx,employee,'requested');
      await tx.$executeRaw`INSERT INTO sandbox_payer_refresh
        (platform_hash,connection,claim_id,policy,available,cents,observed,audit) VALUES
        (${platform},${connection}::uuid,${grant.claim}::uuid,${snapshot}::jsonb,${result.available},
         ${result.request},${new Date(sample.observed)},${id}::uuid)`;
      return true;
    },
    async confirm(tx:Tx,employee:string,id:string,ref:string) {
      await lockPayer(tx,platform);
      const policy = await effective(tx);
      const row = await current(tx,JSON.stringify(policy.revision ? policy : grant.fundingPolicy));
      if (row?.id!==id || row.connection!==connection || !row.sending) throw changed();
      await record(tx,employee,id,'confirmed',ref);
    },
    async report(tx:Tx,viewer?:string):Promise<Refresh> {
      const policy = await effective(tx);
      const row = await current(tx,JSON.stringify(policy.revision ? policy : grant.fundingPolicy));
      const last = await latest(tx);
      const entry = last && await proof(tx,last.id);
      const requests = await tx.$queryRaw<{
        id:string; at:Date; cents:bigint; available:bigint; automated:boolean;
        stage:'requested'|'sending'|'confirmed'|'superseded'; reference:string|null;
        net:bigint|null; fee:bigint|null; refunded:bigint|null; cleared:boolean|null; disputed:boolean|null;
      }[]>`
        SELECT r.id, a.at, r.cents, r.available, (a.actor='funding monitor') AS automated,
          COALESCE(e.stage,'requested') AS stage,e.reference,d.net,d.fee,d.refunded,d.cleared,d.disputed
        FROM sandbox_payer_refresh r JOIN audit_events a ON a.id=r.audit
        LEFT JOIN LATERAL (SELECT stage,reference FROM sandbox_refresh_events WHERE request=r.id
          ORDER BY (stage='sending') ASC LIMIT 1) e ON true
        LEFT JOIN LATERAL (SELECT net,fee,refunded,cleared,disputed FROM sandbox_deposit_evidence
          WHERE request=r.id ORDER BY seq DESC LIMIT 1) d ON true
        WHERE r.platform_hash=${platform} AND r.connection=${connection}::uuid
        ORDER BY a.at DESC,r.id DESC LIMIT 50`;
      const history = requests.map(r=>({
        id:r.id,at:r.at.toISOString(),automated:r.automated,cents:Number(r.cents),available:Number(r.available),
        stage:r.stage,reference:r.reference ? 'pi_…'+r.reference.slice(-4) : null,
        ...(r.net!==null && {deposit:{net:Number(r.net),fee:Number(r.fee),refunded:Number(r.refunded),
          cleared:r.cleared===true,disputed:r.disputed===true}}),
      }));
      return {group:grant.group,policyRevision:policy.revision,reserve:policy.reserve,history,formula:policy.formula,...(policy.sandboxLimit && {limit:policy.sandboxLimit}),target:policy.target,threshold:policy.threshold,initial:policy.initial,
        ...(entry && {deposit:{net:entry.net,fee:entry.fee,refunded:entry.refunded,cleared:entry.cleared,disputed:entry.disputed}}),
        lastReference:last ? 'pi_…'+last.reference.slice(-4) : null,
        open:row ? {id:row.id,cents:Number(row.cents),sending:row.sending,
          due:new Date(row.at.getTime()+policy.noticeMs).toISOString(),
          ...(correction(row,viewer) && {correctable:true as const}),allowed:canFund(row,viewer),recipients:policy.recipients} : null};
    },
  };
}
