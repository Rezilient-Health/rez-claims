// Read only. Compare the actual queue with each claim detail without changing a claim.
import assert from 'node:assert/strict';
import { LocalRuns, Overview } from '@rez-claims/contracts';
import { claimTasks, localLedgerHold } from '../apps/web/src/claimTasks.ts';
import { recoveryPaths } from '../apps/web/src/recoveryPaths.ts';

const port = Number(process.argv[2] ?? '4311');
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535);
async function read(path,schema) {
  const response = await fetch('http://127.0.0.1:'+port+'/api/'+path,
    {redirect:'error', signal:AbortSignal.timeout(30000)});
  assert.equal(response.status,200);
  return schema.parse(await response.json());
}
const {rows} = await read('operations', Overview);
assert.ok(rows.length);
assert.equal(new Set(rows.map(row=>row.id)).size,rows.length,'Duplicate queue entries');
const runs = Map.groupBy(rows,r=>r.batch);
const issues = new Map();
let verified=0;
const tasks = new Set();
for (const [batch,group] of runs) {
  const [detail] = await read('local-runs?batch='+batch,LocalRuns);
  assert.equal(detail.id,batch);
  assert.equal(detail.claims.length,group.length,'Mismatch between run and queue counts');
  for (const row of group) {
    const c=detail.claims.find(c=>c.id===row.id);
    assert.ok(c,'Missing claim detail');
    const history=c.exchangeReferrals??[];
    assert.ok(JSON.stringify(row.exchangeReferrals??[])===JSON.stringify(history),
      'Queue and detail referral histories differ');
    assert.equal(new Set(history.map(r=>r.audit)).size,history.length,'Repeated referral event');
    for (const [i,finding] of history.entries()) {
      if (!finding.finding) continue;
      const [reply,request]=history.slice(i+1).filter(r=>r.issue===finding.issue &&
        r.version===finding.version && r.receipt===finding.receipt && r.document===finding.document);
      assert.equal(reply?.stage,'RECEIVED');
      assert.equal(request?.stage,'REQUESTED');
      assert.ok(request.reference && reply.reference,'Missing reply correlation');
      assert.equal(finding.stage,finding.finding==='MATCHED'?'OPERATIONS':'LEAD');
    }
    const blocked=detail.reservationGroups?.some(g=>!g.verified &&
      (g.observed.includes(c.id)||g.items.some(item=>item.id===c.id)));
    const actual=claimTasks(c,blocked,localLedgerHold(c,detail));
    const queue=claimTasks(row);
    if (JSON.stringify(queue)!==JSON.stringify(actual)) {
      const key=queue.map(t=>t.title).join(' + ')+' -> '+actual.map(t=>t.title).join(' + ');
      issues.set(key,1+(issues.get(key)??0));
    }
    assert.ok(actual.length);
    for (const t of actual) {
      tasks.add(t.team+' · '+t.title);
      if (t.stage==='Complete' && t.title==='Duplicate review complete') {
        assert.equal(c.claim,'REJECTED');
        assert.deepEqual(c.reasons,['EXACT_DUPLICATE']);
        assert.ok(c.duplicateOf && c.duplicateOf===row.duplicateOf);
        assert.equal(c.exchangeReferrals.find(r=>r.issue==='REJECTION').priorClaim,c.duplicateOf);
        assert.equal(c.payment,'NONE');
        assert.equal(c.remit,'NONE');
        assert.ok(!c.documents.some(d=>d.kind==='835'));
        continue;
      }
      if (t.stage==='Complete') {assert.equal(c.payment,'RECONCILED');continue;}
      assert.ok(t.team);
      const paths=recoveryPaths(t,c.reasons);
      assert.ok(paths.length);
      for (const p of paths) {
        assert.ok(p.evidence && p.next && p.escalation);
        if (p.partner) assert.ok(p.request);
      }
    }
    verified++;
  }
}
console.log({runs:runs.size,verified,taskTypes:tasks.size,issues:Object.fromEntries(issues)});
assert.equal(verified,rows.length);
assert.equal(issues.size,0,'Queue and detail tasks differ');
