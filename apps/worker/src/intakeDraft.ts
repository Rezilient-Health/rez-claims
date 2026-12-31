import { createHash } from 'node:crypto';
import { ReplyPolicy, ReplyReview } from '@rez-claims/contracts';
import { reviewMisroute } from '@rez-claims/domain';
import {
  tokenize,
  indexClaimArchive,
  inspectTestSubmissions,
  encodeTestReply,
  verifyTestReply,
  type Reply,
  type IntakeItem,
  type SyntaxGroup,
} from '@rez-claims/x12';

type Stage = 'ta1' | 'syntax' | 'claim';
type Input = {
  policy: unknown;
  // Independent test-host snapshot. Never populated from submitted review fields by the worker.
  authority: {
    policyDigest: string;
    decisions: readonly {
      reviewer: string;
      role: 'benefits' | 'reviewer';
      organization: string;
      source: string;
      current: boolean;
      event: string;
      digest: string;
    }[];
  };
  revision: string;
  profile: number;
  organization: string;
  receipt: string;
  archive: string;
  received: number;
  now: number;
  control: string;
  stage: Stage;
  reviews: readonly unknown[];
  previous: 'distinct' | 'duplicate' | 'reused';
};
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const hold = (reason: string, owner = 'Integration') =>
  ({ status: 'held', reason, owner, releaseAllowed: false }) as const;

export const intakeReviewDigest = (value: unknown) =>
  hash(new TextEncoder().encode(JSON.stringify(ReplyReview.parse(value))));
export const intakePolicyDigest = (value: unknown) =>
  hash(new TextEncoder().encode(JSON.stringify(ReplyPolicy.parse(value))));

// Internal isolated test host only. Never accepts a web request, changes acceptance, or sends a reply.
export function draftIntakeResponse(bytes: Uint8Array, input: Input) {
  try {
    const policy = ReplyPolicy.parse(input.policy);
    const p = policy.edi.profile;
    const stage = input.stage;
    if (
      input.authority.policyDigest !== intakePolicyDigest(policy) ||
      policy.revision !== input.revision ||
      policy.edi.version !== input.profile ||
      policy.organization !== input.organization ||
      !['ta1', 'syntax', 'claim'].includes(stage) ||
      p.partnerQualifier !== 'ZZ' ||
      p.rezQualifier !== 'ZZ' ||
      !Number.isSafeInteger(input.now) ||
      !Number.isSafeInteger(input.received) ||
      input.received > input.now ||
      input.received < policy.validFrom ||
      input.now > policy.through ||
      Date.parse(policy.edi.at) > input.received ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(input.receipt) ||
      hash(bytes) !== input.archive
    )
      return hold('Verify receipt and policy version');
    if (input.previous === 'duplicate') return hold('Link the existing response');
    const mode = p[stage];
    if (
      mode === 'Confirm' ||
      p[(stage + 'Issuer') as 'ta1Issuer' | 'syntaxIssuer' | 'claimIssuer'] !== 'Rezilient'
    )
      return hold('Confirm response responsibility');
    if (mode === 'Not requested') return hold('Response not requested');
    const minutes = Number(p[(stage + 'Minutes') as 'ta1Minutes' | 'syntaxMinutes' | 'claimMinutes']);
    const deadline = input.received + minutes * 60000;
    if (!minutes || input.now >= deadline) return hold('Review response deadline');
    const { segments } = tokenize(bytes);
    const isa = segments[0]!,
      iea = segments.at(-1)!;
    if (
      isa[15] !== 'T' ||
      isa[1] !== '00' ||
      isa[3] !== '00' ||
      isa[2] !== ' '.repeat(10) ||
      isa[4] !== ' '.repeat(10) ||
      !['0', '1'].includes(isa[14] ?? '') ||
      !/^\d{9}$/.test(iea[2] ?? '') ||
      isa[12] !== '00501' ||
      isa[5] !== 'ZZ' ||
      isa[7] !== 'ZZ' ||
      isa[6]?.trimEnd() !== p.partnerIsa ||
      isa[8]?.trimEnd() !== p.rezIsa ||
      iea[0] !== 'IEA' ||
      segments.filter((s) => s[0] === 'ISA' || s[0] === 'IEA').length !== 2 ||
      !['distinct', 'reused'].includes(input.previous)
    )
      return hold('Verify test routing');
    const generated = new Date(input.now).toISOString().replace(/\D/g, '').slice(0, 12);
    const address = {
      sender: p.partnerIsa,
      receiver: p.rezIsa,
      senderGs: p.partnerGs,
      receiverGs: p.rezGs,
      original: isa[13]!,
      date: isa[9]!,
      time: isa[10]!,
      control: input.control,
      generated,
    };
    const finish = (reply: Reply, error: boolean, reviews: ReplyReview[] = []) => {
      if (mode === 'On error' && !error) return hold('No error response due');
      const output = encodeTestReply(address, reply);
      const verified = verifyTestReply(output, address, reply);
      return {
        ...verified,
        status: 'draft' as const,
        bytes: output,
        evidence: {
          receipt: input.receipt,
          archive: input.archive,
          organization: policy.organization,
          partner: p.partner,
          revision: policy.revision,
          profile: policy.edi.version,
          catalog: policy.catalog,
          control: address.original,
          form: policy.form,
          deadline,
          reviews,
          policyDigest: input.authority.policyDigest,
          decisionEvents: reviews.map((_, i) => input.authority.decisions[i]!.event),
          sha256: hash(output),
        },
      };
    };
    if (isa[13] !== iea[2] || input.previous === 'reused') {
      if (stage !== 'ta1' || (input.previous === 'reused' && p.reused !== 'TA1 rejection'))
        return hold('Resolve interchange control');
      return finish({ kind: 'TA1', reason: isa[13] !== iea[2] ? '001' : '025' }, true);
    }
    const guide = p.guides[policy.form];
    const index = indexClaimArchive(
      bytes,
      { size: bytes.length, sha256: input.archive },
      {
        usage: 'T',
        direction: 'inbound',
        interchangeVersion: '00501',
        sender: { qualifier: 'ZZ', interchangeId: p.partnerIsa, applicationId: p.partnerGs },
        receiver: { qualifier: 'ZZ', interchangeId: p.rezIsa, applicationId: p.rezGs },
        guides: [{ group: 'HC', version: guide, format: policy.form }],
      },
    );
    if (stage === 'ta1') return finish({ kind: 'TA1', reason: '000' }, false);
    if (index.groups !== 1) return hold('Review each functional group separately');
    const transactions: SyntaxGroup['transactions'] = index.entries.map((entry) => {
      const parts = segments.slice(entry.firstSegment - 1, entry.lastSegment);
      if (
        parts[1]?.[0] !== 'BHT' ||
        parts[1][1] !== '0019' ||
        parts[1][2] !== '00' ||
        !/^SYN-[A-Z0-9-]{1,30}$/.test(parts[1][3] ?? '') ||
        parts.filter((s) => s[0] === 'BHT').length !== 1 ||
        parts.some(
          (s) =>
            s[0] === 'CLM' &&
            (!s[1]?.trim() || (s[2]?.trim() && !/^\d{1,9}(?:\.\d{1,2})?$/.test(s[2])) || !s[5]?.trim()),
        ) ||
        parts[0]?.[3] !== guide ||
        !parts.some((s) => s[0] === 'CLM')
      )
        throw Error('UNSUPPORTED_STRUCTURE');
      const missing = parts.flatMap((s, i) => (s[0] === 'CLM' && !s[2]?.trim() ? [i + 1] : []));
      if (missing.length > 1) throw Error('MULTIPLE_ERRORS');
      return { control: entry.transaction, ...(missing.length ? { missingChargeAt: missing[0]! } : {}) };
    });
    const error = transactions.some((t) => t.missingChargeAt !== undefined);
    if (!error) {
      const parsed = inspectTestSubmissions(bytes);
      if (parsed.some((c) => c.issues.some((issue) => issue !== 'CHARGE_TOTAL')))
        return hold('Review unsupported service structure');
    }
    if (stage === 'syntax')
      return finish(
        { kind: '999', source: { group: index.entries[0]!.group, guide, transactions } },
        error,
      );
    if (error || transactions.length !== 1)
      return hold('Review transaction sets before claim acknowledgment');
    const claims = inspectTestSubmissions(bytes);
    if (input.reviews.length !== claims.length) return hold('Review each claim', 'Benefits & Claims');
    const members: string[] = [];
    let member: string | undefined,
      payer: string | undefined,
      inClaim = false;
    for (const s of segments) {
      if (s[0] === 'HL' && s[3] !== '23') {
        member = payer = undefined;
        inClaim = false;
      }
      if (s[0] === 'NM1' && !inClaim && s[1] === 'IL') {
        if (member !== undefined || (s[9] && s[8] !== 'MI')) return hold('Verify subscriber context');
        member = s[9] ?? '';
      }
      if (s[0] === 'NM1' && !inClaim && s[1] === 'PR') {
        if (payer !== undefined || s[8] !== 'PI') return hold('Verify payer context');
        payer = s[9];
      }
      if (s[0] === 'CLM') {
        if (member === undefined || payer !== p.payerId || !payer)
          return hold('Verify member and payer');
        members.push(member);
        inClaim = true;
      }
    }
    const reviews = input.reviews.map((v) => ReplyReview.parse(v));
    const grants = input.authority.decisions;
    if (grants.length !== reviews.length || new Set(grants.map((g) => g.event)).size !== grants.length)
      return hold('Verify the recorded reviewer decisions', 'Operations');
    const items: IntakeItem[] = [];
    for (const c of claims) {
      const i = c.ordinal - 1,
        r = reviews[i]!;
      if (
        grants[i]?.current !== true ||
        grants[i]?.digest !== intakeReviewDigest(r) ||
        grants[i]?.role !== r.role ||
        grants[i]?.reviewer !== r.reviewer ||
        grants[i]?.organization !== input.organization ||
        grants[i]?.source !== r.source ||
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(grants[i]!.event) ||
        r.reference !== c.reference ||
        r.ordinal !== c.ordinal ||
        r.archive !== input.archive ||
        r.receipt !== input.receipt ||
        r.policy !== policy.revision ||
        r.profile !== policy.edi.version ||
        r.at < input.received ||
        r.at > input.now ||
        c.group !== policy.group ||
        c.issues.length ||
        c.otherCoverage ||
        c.prior.length ||
        !c.billingNpi ||
        c.frequency !== '1'
      )
        return hold('Verify original claim and review evidence', 'Operations');
      if (r.stage !== 'pending') return hold('Preserve prior claim decision', 'Benefits & Claims');
      if (r.reason === 'identifier') {
        if (!policy.missingIdentifier || members[i] !== '' || c.subscriber)
          return hold('Verify missing subscriber ID', 'Benefits & Claims');
      } else {
        if (!c.subscriber || !c.patient) return hold('Verify patient identity', 'Benefits & Claims');
        const agreement = policy.wrongPayer;
        const action = reviewMisroute({
          ...r,
          decisionTime: r.at,
          responseDeadline: deadline,
          ...(agreement ? { agreement: { ...agreement, codes: [agreement.code] } } : {}),
        });
        if (action.next !== (r.reason === 'accepted' ? 'RESUME_INTAKE' : 'PROPOSE_277CA'))
          return hold(action.next, 'Benefits & Claims');
      }
      const dates = c.lines.flatMap((l) => l.dates).sort();
      items.push({
        status: r.reason,
        reference: c.reference,
        member: members[i]!,
        provider: c.billingNpi,
        start: dates[0]!,
        end: dates.at(-1)!,
        cents: c.cents,
      });
    }
    return finish(
      { kind: '277CA', batch: segments[3]![3]!, claims: items },
      items.some((i) => i.status !== 'accepted'),
      reviews,
    );
  } catch {
    return hold('Inspect the original 837 and reviewed response profile');
  }
}
