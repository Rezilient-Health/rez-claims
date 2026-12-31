import type { createLocalClaims } from '@rez-claims/db';
import { RouteComparison, Participation } from '@rez-claims/contracts';
import {managedTestRoute} from '@rez-claims/db';
import { verifyEmployerRoute, compareEnrollment, reviewPayee, providerParticipation, submissionGate } from '@rez-claims/domain';
import { controlScope } from '@rez-claims/db';
import type { createReceiptStore } from '@rez-claims/db';
import type { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { submissionTasks, type decisionLibrary } from '@rez-claims/contracts';
import { inspectTestSubmissions, indexClaimArchive, type ClaimRoute } from '@rez-claims/x12';

// Re-open the recorded archive only. This path cannot enqueue work or publish a response.
async function verified837(
  receipts: Pick<ReturnType<typeof createReceiptStore>, 'archiveMetadata'>,
  archive: Pick<LocalFolderExchangeAdapter, 'readVerifiedArchive'>,
  receiptId: string,
  route: ClaimRoute,
) {
  if (route.direction !== 'inbound' || route.usage !== 'T') throw Error('TEST_INBOUND_ONLY');
  const receipt = await receipts.archiveMetadata(receiptId);
  if (!receipt || receipt.receipt_id !== receiptId || !/^[a-f0-9]{64}$/.test(receipt.sha256) ||
      receipt.archive_ref !== receipt.sha256 + '.bin') throw Error('INVALID_RECEIPT');
  const bytes = await archive.readVerifiedArchive(receipt.sha256);
  if (!bytes || BigInt(bytes.length) !== receipt.size) throw Error('ARCHIVE_READ_FAILED');
  const index = indexClaimArchive(bytes, { size: bytes.length, sha256: receipt.sha256 }, route);
  if (receipt.duplicate_of) {
    const original = await receipts.archiveMetadata(receipt.duplicate_of);
    if (!original || original.receipt_id !== receipt.duplicate_of || original.duplicate_of ||
        original.archive_ref !== receipt.archive_ref || original.size !== receipt.size ||
        original.sha256 !== receipt.sha256) throw Error('INVALID_DUPLICATE_RECEIPT');
    return { status: 'duplicate' as const, receiptId, original: original.receipt_id };
  }
  return { status: 'indexed' as const, receiptId, index, bytes };
}

export async function preflight837(...args: Parameters<typeof verified837>) {
  const result = await verified837(...args);
  if (result.status === 'duplicate') return result;
  return {status:result.status,receiptId:result.receiptId,index:result.index};
}

// Read the exact archived bytes that passed preflight. Never expose identifiers,
// create review jobs, accept controls or return tasks for a duplicate receipt.
export async function planTest837(library:ReturnType<typeof decisionLibrary>, ...args:Parameters<typeof verified837>) {
  const [receipts,archive,id,route]=args;
  const verified=await verified837(receipts,archive,id,structuredClone(route));
  if(verified.status==='duplicate')return verified;
  const claims=inspectTestSubmissions(verified.bytes).map(item=>{
    if(verified.index.entries[item.transaction-1]?.format!==item.form)throw Error('TRANSACTION_ROUTE_MISMATCH');
    const plan=submissionTasks(item,library);
    return {form:item.form,issues:item.issues,...plan,gate:submissionGate(item,plan,null,null)};
  });
  return {status:'planned' as const,receiptId:id,claims};
}

// Read-only Benefits comparison. External responses cannot authorize a release.
export async function inspectParticipation(
  organization: string, roster: unknown, ...args: Parameters<typeof verified837>
) {
  const verified = await verified837(...args);
  if (verified.status === 'duplicate') return verified;
  const claims = inspectTestSubmissions(verified.bytes).map(item => ({
    ordinal: item.ordinal, ...providerParticipation(item, organization, roster),
  }));
  return {status:'compared' as const, receiptId:verified.receiptId, claims};
}

// Resolve scope by receipt and ordinal outside the file, never from an 837 party.
export async function inspectPayee(
  ordinal: number, scope: unknown, directory: unknown, ...args: Parameters<typeof verified837>
) {
  const verified = await verified837(...args);
  if (verified.status === 'duplicate') return verified;
  const item = inspectTestSubmissions(verified.bytes)[ordinal - 1];
  if (!item || item.ordinal !== ordinal) throw Error('INVALID_CLAIM_ORDINAL');
  return {receiptId:verified.receiptId, ordinal, ...reviewPayee(item,scope,directory)};
}

// Finance records are trusted host inputs, separate from both the directory and the 837.
export async function inspectEnrollment(
  ordinal: number,
  scope: unknown,
  directory: unknown,
  current: Parameters<typeof compareEnrollment>[3],
  record: unknown,
  ...args: Parameters<typeof verified837>
) {
  const verified = await verified837(...args);
  if (verified.status === 'duplicate') return verified;
  const item = inspectTestSubmissions(verified.bytes)[ordinal - 1];
  if (!item || item.ordinal !== ordinal) throw Error('INVALID_CLAIM_ORDINAL');
  return {
    receiptId: verified.receiptId,
    ordinal,
    ...compareEnrollment(item, scope, directory, current, record),
  };
}

// Separate from read-only preflight. Scope ISA13 to the interchange parties,
// independent of group versions, application IDs and transaction order.
export async function register837(
  receipts: Pick<ReturnType<typeof createReceiptStore>, 'archiveMetadata' | 'registerTestControl'>,
  archive: Pick<LocalFolderExchangeAdapter, 'readVerifiedArchive'>,
  receiptId: string,
  route: ClaimRoute,
) {
  const profile = structuredClone(route);
  const result = await preflight837(receipts, archive, receiptId, profile);
  const trusted = testRoute(profile.sender.interchangeId);
  if (profile.usage !== trusted.usage || profile.direction !== trusted.direction ||
      profile.interchangeVersion !== trusted.interchangeVersion ||
      profile.sender.qualifier !== trusted.sender.qualifier ||
      profile.sender.applicationId !== trusted.sender.applicationId ||
      profile.receiver.qualifier !== trusted.receiver.qualifier ||
      profile.receiver.interchangeId !== trusted.receiver.interchangeId ||
      profile.receiver.applicationId !== trusted.receiver.applicationId ||
      !profile.guides.every((g) => trusted.guides.some((t) =>
        g.group === t.group && g.version === t.version && g.format === t.format)))
    throw Error('UNKNOWN_TEST_ROUTE');
  if (result.status === 'duplicate') return result;
  const scopeHash = controlScope(profile, result.index.interchange);
  const original = await receipts.registerTestControl(receiptId, result.index.sha256, scopeHash);
  if (original) return { status: 'conflict' as const, reason: 'REUSED_CONTROL' as const, receiptId, original };
  return result;
}

// These generated routes are the entire local test allowlist. An archived
// ISA may select a profile, but may never define its own sender or guide.
function testRoute(sender: string): ClaimRoute {
  if(sender==='SYN-PARTNER')return structuredClone(managedTestRoute);
  if (sender !== 'SYN' && sender !== 'ALT') throw Error('UNKNOWN_TEST_ROUTE');
  return {
    usage: 'T', direction: 'inbound', interchangeVersion: '00501',
    sender: { qualifier: 'ZZ', interchangeId: sender, applicationId: 'FROM' },
    receiver: { qualifier: 'ZZ', interchangeId: 'TEST', applicationId: 'TO' },
    guides: [
      { group: 'FIX', version: 'PRO', format: '837P' },
      { group: 'FIX', version: 'FAC', format: '837I' },
    ],
  };
}

export async function verifyTestControls(
  receipts: ReturnType<typeof createReceiptStore>,
  archive: Pick<LocalFolderExchangeAdapter, 'readVerifiedArchive'>,
) {
  try {
    for (const row of await receipts.testControlEvidence()) {
      const receipt = await receipts.archiveMetadata(row.receipt_id);
      if (!receipt || receipt.duplicate_of || receipt.sha256 !== row.sha256 ||
          receipt.archive_ref !== row.sha256 + '.bin') throw Error('INVALID_CONTROL_SOURCE');
      const bytes = await archive.readVerifiedArchive(row.sha256);
      if (!bytes || BigInt(bytes.length) !== receipt.size) throw Error('ARCHIVE_READ_FAILED');
      // ISA06 is fixed width. indexClaimArchive verifies the complete envelope.
      const route = testRoute(bytes.subarray(35, 50).toString('ascii').trimEnd());
      const index = indexClaimArchive(bytes, { size: bytes.length, sha256: row.sha256 }, route);
      if (controlScope(route, index.interchange) !== row.scope_hash)
        throw Error('CONTROL_EVIDENCE_MISMATCH');
    }
  } catch {
    throw Error('LOCAL_ARCHIVE_PREFLIGHT_FAILED');
  }
}

// The durable receipt is the retry point even if the sender removed the drop.
// Restrict automatic registration to the exact local rehearsal manifest.
export async function registerPendingExamples(
  receipts: ReturnType<typeof createReceiptStore>,
  archive: LocalFolderExchangeAdapter,
) {
  for (const row of await receipts.pendingTestControls())
    await register837(receipts, archive, row.receipt_id, testRoute('SYN'));
}

// Explicit worker call only. The polling loop cannot enable a profile.
// Resolve the same trusted policy and authenticated employee on every invocation.
export async function reviewTest837(
  store: ReturnType<typeof import('@rez-claims/db').createScheduleTasks>,
  receipts: ReturnType<typeof createReceiptStore>,
  archive: Pick<LocalFolderExchangeAdapter,'readVerifiedArchive'>,
  receiptId:string,
  ordinal:number,
  policy:unknown,
  sign?:Parameters<typeof store.evaluate>[5],
) {
  const route=testRoute('SYN-PARTNER');
  const result=await register837(receipts,archive,receiptId,route);
  if(result.status!=='indexed')return result;
  const bytes = await archive.readVerifiedArchive(result.index.sha256);
  if(!bytes)throw Error('ARCHIVE_READ_FAILED');
  return {status:'review' as const,task:await store.evaluate(receiptId,ordinal,bytes,route,policy,sign)};
}

// The host provides verified employer history and a claim-specific site assignment.
// Never select a site just because it is the only route for this employer.
export async function inspectEmployerRoute(
  directory: Pick<ReturnType<typeof createLocalClaims>, 'employers'>,
  assignment: unknown,
  roster: unknown,
  ...args: Parameters<typeof verified837>
) {
  const scope = RouteComparison.safeParse(assignment).data;
  const network = Participation.safeParse(roster).data;
  const hold = (reason: string) => ({ reason, paymentAllowed: false } as const);
  if (!scope || scope.receipt !== args[2] || !network || network.version !== scope.network ||
      network.group !== scope.group || network.organization !== scope.organization)
    return hold('Verify employer scope');
  const verified = await verified837(...args);
  if (verified.status === 'duplicate') return hold('Review original submission');
  const item = inspectTestSubmissions(verified.bytes)[scope.ordinal - 1];
  if (!item || item.ordinal !== scope.ordinal || item.group !== scope.group ||
      item.frequency !== '1' || item.issues.length || item.drugDetail || !item.lines.length)
    return hold('Verify submission');
  const history = (await directory.employers()).history.map(e => e.change);
  const reason = verifyEmployerRoute(history, scope, item);
  if (reason) return hold(reason);
  return providerParticipation(item, scope.organization, network);
}

import { createHash } from 'node:crypto';
import { ComponentAssignment } from '@rez-claims/contracts';
import { compareComponents } from '@rez-claims/domain';

// Only the test worker can invoke this comparison. No response, routing, or payment mutation.
export async function inspectComponents(
  host: {
    assignment: unknown;
    policy: unknown;
    network: unknown;
    directory: Pick<ReturnType<typeof createLocalClaims>, 'employers'>;
    read: (scope: ComponentAssignment) => Promise<unknown>;
  },
  ...args: Parameters<typeof verified837>
) {
  const scope = ComponentAssignment.safeParse(host.assignment).data;
  const hold=(reason:string)=>({status:'held',reason,owner:'Operations',paymentAllowed:false} as const);
  if (!scope || scope.receipt !== args[2]) return hold('Verify assigned receipt');
  const {policy,network}=structuredClone({policy:host.policy,network:host.network});
  const original=await verified837(...args);
  if(original.status==='duplicate'||original.index.sha256!==scope.archive)return hold('Verify original receipt');
  const item=inspectTestSubmissions(original.bytes,undefined,scope)[scope.ordinal-1];
  if(!item||item.issues.length||item.group!==scope.group||item.reference!==scope.reference||
    item.dependent!==(scope.relationship!=='self'))return hold('Review source assignment');
  const history=(await host.directory.employers()).history.map(e=>e.change);
  const snapshot=await host.read(structuredClone(scope)).catch(()=>null);
  const result=compareComponents(item,scope,history,snapshot,network,policy);
  const submitted = createHash('sha256').update(JSON.stringify([
    scope.organization,scope.group,scope.plan,item.reference,item.form,item.dependent,
    item.lines.map(l=>[l.number,l.code,l.modifiers,l.revenue,item.form==='837P'?l.pos:item.facility,
      l.cents,l.units,l.unitBasis]),
  ])).digest('hex');
  return {...result,evidence:{submitted,receipt:scope.receipt,archive:scope.archive,ordinal:scope.ordinal,
    claim:scope.claimId,revision:scope.revision,eligibility:scope.eligibilityVersion,
    engagement:scope.engagementVersion,policy:scope.policyVersion,network:scope.network}};
}
