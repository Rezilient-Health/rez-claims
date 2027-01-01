import { financeReview } from '@rez-claims/domain';
import type { ManagedSettings, ProcessingPolicy } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

type Assignment = ManagedSettings['receipts'][number];
type Row = {
  id:string; receipt:string; ordinal:number; revision:number; archive:string;
  evidence:{form:string; linkedOriginal:string; linkedControl:string; assignmentHash:string; followup:string; exposure:{
    expected:number; paid:number; acknowledged:boolean; bank:string; bankAmount:number
  }};
};

// Only request missing evidence for an already linked payment. A conflict stays internal.
export async function financialContacts(tx:Prisma.TransactionClient,p:ProcessingPolicy,
  assignments:ReadonlyMap<string,Assignment>|undefined,digest:(value:unknown)=>string) {
  const rows=await tx.$queryRaw<Row[]>`
    SELECT t.id,t.receipt_id AS receipt,t.ordinal,t.revision,f.sha256 AS archive,t.evidence
    FROM local_schedule_tasks t
    JOIN inbound_files f ON f.receipt_id=t.receipt_id AND f.sha256=t.evidence->>'archive'
    JOIN intake_history h ON h.receipt_id=f.receipt_id AND h.verified AND h.linked AND f.duplicate_of IS NULL
    JOIN local_original_links l ON l.task_id=t.id AND l.organization=${p.organization}
      AND l.employer_group=${p.group} AND l.form=t.evidence->>'form'
      AND l.original=t.evidence->>'linkedOriginal' AND l.payer_control=t.evidence->>'linkedControl'
    WHERE t.policy_hash=${digest(p)} AND t.policy_revision=${p.revision}
      AND t.evidence->>'organization'=${p.organization} AND t.evidence->>'group'=${p.group}
      AND t.evidence->>'owner'='finance'
      AND t.evidence->>'followup' IN ('CHECK_PENDING_PAYMENT','AWAIT_ACKNOWLEDGMENT')
      AND NOT EXISTS (SELECT FROM local_schedule_tasks n WHERE n.receipt_id=t.receipt_id
        AND n.ordinal=t.ordinal AND n.revision>t.revision)
      AND NOT EXISTS (SELECT FROM local_original_links x WHERE x.organization=l.organization
        AND x.employer_group=l.employer_group AND (x.original=l.original OR
          (x.form=l.form AND x.payer_control=l.payer_control))
        AND (x.original,x.form,x.payer_control)<>(l.original,l.form,l.payer_control))
      AND NOT EXISTS (SELECT FROM local_original_links x JOIN local_correspondence c ON c.request_id=x.task_id
        WHERE x.organization=l.organization AND x.employer_group=l.employer_group AND x.original=l.original
        AND x.task_id<>t.id AND c.state IN ('MANUAL','SUBMITTED')
        AND c.issue=CASE WHEN t.evidence->>'followup'='CHECK_PENDING_PAYMENT' THEN 'SETTLEMENT' ELSE 'DELIVERY' END)`;
  return rows.flatMap(({id,receipt,ordinal,archive,revision,evidence:e})=>{
    const a=assignments?.get(receipt+'/'+ordinal), prior=a?.prior, x=e.exposure;
    if (!a || !prior || a.sha256!==archive || digest(a)!==e.assignmentHash || !x ||
        e.form!==prior.form || e.linkedOriginal!==prior.original || e.linkedControl!==prior.payerControl ||
        x.expected!==prior.expected || x.paid!==prior.paid || x.bank!==prior.bank.state ||
        x.bankAmount!==prior.bank.amount || x.acknowledged!==prior.acknowledged) return [];
    const {step}=financeReview({issues:prior.issues,evidence:prior},prior.bank,prior.expected,prior.acknowledged);
    const external=e.followup==='CHECK_PENDING_PAYMENT' ? 'SETTLEMENT' as const : 'DELIVERY' as const;
    if(step!==(external==='SETTLEMENT'?'AWAIT_SETTLEMENT':'AWAIT_ACKNOWLEDGMENT'))return [];
    return [{requestId:id,line:'all',revision,correction:false,responses:0,external}];
  });
}
