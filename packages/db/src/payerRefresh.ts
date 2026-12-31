import type { OperationsGrant, PaymentSetupBoard } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';
import { lockPayer, readPosition } from './payerPosition.js';

type Tx = Prisma.TransactionClient;
type Observation = {cash:number; observed:number; transfers:number};
export type Deposit = {posting:string;net:number;fee:number;refunded:number;cleared:boolean;disputed:boolean};
type Open = { id:string; cents:bigint; sending:boolean; connection:string; same:boolean; at:Date; actor:string };
type Refresh = NonNullable<NonNullable<PaymentSetupBoard[number]['stripe']>['refresh']>;
const changed = () => Error('BANK_MISMATCH');

// The standing policy creates internal requests only. A separate Finance command
// confirms one immutable request against a new observation before calling the bank.
export function payerRefresh(grant:OperationsGrant, platform:string, connection:string,
  fixture:(batch:string, connection:string)=>boolean) {
  const policy = grant.fundingPolicy;
  if (!policy) return;
  const snapshot = JSON.stringify(policy);
  async function current(tx:Tx) {
    const rows = await tx.$queryRaw<Open[]>`
      SELECT r.id,r.cents,r.connection,r.policy=${snapshot}::jsonb AS same,a.at,a.employee_id AS actor,
        EXISTS(SELECT FROM sandbox_refresh_events e WHERE e.request=r.id AND e.stage='sending') AS sending
      FROM sandbox_payer_refresh r JOIN audit_events a ON a.id=r.audit
      WHERE r.platform_hash=${platform} AND NOT EXISTS
        (SELECT FROM sandbox_refresh_events e WHERE e.request=r.id AND e.stage<>'sending') LIMIT 2`;
    if (rows.length > 1) throw changed();
    return rows[0];
  }
  async function audit(tx:Tx, employee:string, action:string) {
    const result = await tx.audit_events.create({data:{
      entity:'payment_connection',entity_id:connection,employee_id:employee,employee_role:'finance',
      actor:'sandbox finance',action:'PAYER_REFRESH_'+action.toUpperCase(),
    }});
    return result.id;
  }
  async function record(tx:Tx,employee:string,id:string,stage:'sending'|'confirmed'|'superseded',ref:string|null=null) {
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
  function canFund(row:Open,viewer?:string) {
    return !!viewer && grant.authorized && row.same && row.connection===connection &&
      !row.sending && (row.actor!==viewer.toLowerCase() ||
        (policy!.approvals===1 && viewer===grant.sandboxOperator)) &&
      Number(row.cents)>=50 && Number(row.cents)<=(policy!.sandboxLimit ?? 0);
  }
  return {
    latest,
    async reconcile(tx:Tx,employee:string,id:string,entry:Deposit) {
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
    async assess(tx:Tx,employee:string,sample:Observation,confirm?:{request:string;cents:number}) {
      await lockPayer(tx,platform);
      const claim = await tx.local_claims.findUniqueOrThrow({where:{id:grant.claim}});
      const demand = claim.claim_state==='APPROVED' && !claim.payment_connection ? grant.amount : 0;
      const result = await readPosition(tx,platform,sample,policy,demand,fixture);
      const prior = await current(tx);
      if (!result || result.available===null || result.request===null || prior?.sending ||
          (prior && prior.connection!==connection)) {
        if (confirm) throw changed();
        return;
      }
      if (confirm) {
        if (!prior || prior.id!==confirm.request || Number(prior.cents)!==confirm.cents ||
            result.request!==confirm.cents || !canFund(prior,employee)) throw changed();
        await record(tx,employee,prior.id,'sending');
        return;
      }
      if (prior && prior.same && Number(prior.cents)===result.request) return;
      if (prior) await record(tx,employee,prior.id,'superseded');
      if (!result.request) return;
      const id = await audit(tx,employee,'requested');
      await tx.$executeRaw`INSERT INTO sandbox_payer_refresh
        (platform_hash,connection,claim_id,policy,available,cents,observed,audit) VALUES
        (${platform},${connection}::uuid,${grant.claim}::uuid,${snapshot}::jsonb,${result.available},
         ${result.request},${new Date(sample.observed)},${id}::uuid)`;
    },
    async confirm(tx:Tx,employee:string,id:string,ref:string) {
      await lockPayer(tx,platform);
      const row = await current(tx);
      if (row?.id!==id || row.connection!==connection || !row.sending) throw changed();
      await record(tx,employee,id,'confirmed',ref);
    },
    async report(tx:Tx,viewer?:string):Promise<Refresh> {
      const row = await current(tx);
      const last = await latest(tx);
      const entry = last && await proof(tx,last.id);
      return {formula:policy.formula,...(policy.sandboxLimit && {limit:policy.sandboxLimit}),target:policy.target,threshold:policy.threshold,initial:policy.initial,
        ...(entry && {deposit:{net:entry.net,fee:entry.fee,refunded:entry.refunded,cleared:entry.cleared,disputed:entry.disputed}}),
        lastReference:last ? 'pi_…'+last.reference.slice(-4) : null,
        open:row ? {id:row.id,cents:Number(row.cents),sending:row.sending,
          due:new Date(row.at.getTime()+policy.noticeMs).toISOString(),
          allowed:canFund(row,viewer),recipients:policy.recipients} : null};
    },
  };
}
