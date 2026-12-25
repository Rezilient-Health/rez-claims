import { stages } from './MixedResponse.js';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MixedQueue, type Operator } from '@rez-claims/contracts';
import { useWorkspaceEvidence } from './commandAccess.js';
import { FileDetail } from './Intake.js';
import { task, teams } from './MixedFollowup.js';

export function useMixedAssignments(role?: Operator, team = '') {
  const {read,confirm} = useWorkspaceEvidence();
  const specialist = MixedQueue.shape.role.safeParse(role);
  const allowed = specialist.success && (!team || team===role);
  const query = useQuery({
    queryKey:['mixed-queue',role], enabled:allowed, gcTime:0, retry:false,
    queryFn:async ({signal})=>{
      const res = await read('/api/mixed-queue',{signal,cache:'no-store'});
      if (!res.ok) throw Error('Unavailable');
      const queue = MixedQueue.parse(await res.json());
      await confirm(signal);
      if (queue.role!==role) throw Error('Team changed');
      return queue;
    },
    refetchInterval:60000,
  });
  return { specialist, allowed, query };
}

export function MixedQueuePanel({role,team}: {role:Operator;team:string}) {
  const assignments = useMixedAssignments(role,team);
  return <MixedAssignments {...assignments} />;
}

export function MixedAssignments({specialist,allowed,query}: ReturnType<typeof useMixedAssignments>) {
  const [selected,select] = useState<MixedQueue['rows'][number]>();
  const [page,setPage] = useState(0);
  if (!allowed || !specialist.success) return null;
  const data = query.data;
  const title = specialist.data === 'reviewer' ? 'Claims Review' : teams[specialist.data];
  const offset = Math.min(page,Math.max(0,Math.ceil((data?.rows.length ?? 0)/5)-1))*5;
  return <>
    {selected && <FileDetail row={{id:selected.receipt}} focusClaim={selected.claim}
      canBrowse={false} dismiss={()=>{select(undefined); void query.refetch();}} />}
    {query.isPending ? <div className="panel mixed-queue" role="status">Checking mixed-file holds…</div>
      : query.isError ? <section className="panel mixed-queue" role="alert">
      <div><span><b>{title} · Mixed-file holds</b><small>
      Could not verify mixed-file holds.
      </small></span>
      <button className="claim-button" disabled={query.isFetching} onClick={()=>void query.refetch()}>
        {query.isFetching ? 'Checking holds…' : 'Retry holds'}
      </button></div>
    </section> : data && data.rows.length>0 && <section className="panel mixed-queue" aria-label="Mixed-file holds">
      <h2>{title} · Mixed-file holds · {data.rows.length}</h2>
      {data.rows.slice(offset,offset+5).map(row=><div key={row.claim}>
        <span><b>{row.action ? task[row.action] : row.outcome}</b>
          {row.stage&&<small>{stages[row.stage]}</small>}
          <small>Claim {row.reference} · {row.claim.slice(0,8)} · Received {new Date(row.received).toLocaleDateString()}</small>
        </span>
        <button className="claim-button" onClick={()=>select(row)}>Review hold</button>
      </div>)}
      {data.rows.length>5 && <div>
        <button className="claim-button" disabled={!offset} onClick={()=>setPage(offset/5-1)}>Previous holds</button>
        <button className="claim-button" disabled={offset+5>=data.rows.length} onClick={()=>setPage(offset/5+1)}>Next holds</button>
      </div>}
    </section>}
  </>;
}
