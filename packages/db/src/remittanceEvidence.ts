import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { LocalReview, parseCanonicalClaim, scenarios } from '@rez-claims/contracts';
import { assertBalanced, reservationEvidence } from '@rez-claims/domain';

import type { ResponseProblem } from '@rez-claims/contracts';
import { fixture } from './fixture.js';

export const identityEvidence = {
  person: { select: { namespace: true, person_token: true } },
  receipt: { select: { sha256: true, archive_ref: true, duplicate_of: true } },
} as const;

type Identity = {
  batch_id: string;
  scenario: string;
  receipt_id: string;
  canonical: unknown;
  person: { namespace: string; person_token: string } | null;
  receipt: { sha256: string; archive_ref: string; duplicate_of: string | null };
};

// The registry is local. Neither the submitted payer nor the member token
// establishes an MPI link. Verify both against the generated source profile.
export function verifyClaimIdentity(row: Identity) {
  const input = parseCanonicalClaim(row.canonical);
  const scenario = scenarios.find((s) => s === row.scenario);
  if (!scenario) throw Error('INVALID_REMITTANCE_IDENTITY');
  const expected = JSON.parse(fixture(row.batch_id, scenario).toString()).companion;
  if (
    row.person?.namespace !== 'synthetic-v1' ||
    row.person.person_token !== input.memberId ||
    input.memberId !== expected.memberId ||
    input.payerId !== expected.payerId ||
    row.receipt.duplicate_of !== null ||
    row.receipt.archive_ref !== row.receipt.sha256 + '.bin' ||
    input.source.receiptId !== row.receipt_id ||
    input.source.sha256 !== row.receipt.sha256
  )
    throw Error('INVALID_REMITTANCE_IDENTITY');
}

type Claim = Identity & {
  id: string;
  receipt_id: string;
  claim_state: string;
  payment_state: string;
  canonical: unknown;
  review: unknown;
  batch: { trigger_at: string };
  events: {
    actor_id: string | null;
    action: string;
    amount: number | null;
    consumed_at: Date | null;
  }[];
};

// Preserve the existing command error while exposing a bounded check to readers.
export class RemittanceFailure extends Error {
  constructor(readonly check: Extract<ResponseProblem, 'RESERVATION' | 'PAYMENT'>) {
    super('INVALID_REMITTANCE');
  }
}

export function verifyRemittance(
  doc: { id: string; payload: unknown; sha256: string | null },
  row: Claim,
  published: boolean,
) {
  verifyClaimIdentity(row);
  const input = parseCanonicalClaim(row.canonical);
  const review = LocalReview.parse(row.review);
  const amount = review.total;
  const matches = (action: string) =>
    row.events.some((e) => e.action === action && e.amount === amount);
  const trigger = row.batch.trigger_at;
  if (
    !amount ||
    row.claim_state !== 'APPROVED' ||
    input.source.receiptId !== row.receipt_id
  ) throw new RemittanceFailure('PAYMENT');
  if (!reservationEvidence(
      row.payment_state,
      amount,
      row.events.map((e) => ({ ...e, consumedAt: e.consumed_at })),
    ).valid) throw new RemittanceFailure('RESERVATION');
  if (
    !matches('INITIATE') ||
    !(trigger === 'INITIATION' || (trigger === 'SETTLEMENT' && matches('SETTLE')))
  ) throw new RemittanceFailure('PAYMENT');
  if (
    !isDeepStrictEqual(doc.payload, {
      synthetic: true,
      kind: '835',
      documentId: doc.id,
      trace: row.id,
      claim: input.claimReference,
      amount,
      lines: review.lines,
    }) ||
    (published &&
      doc.sha256 !== createHash('sha256').update(JSON.stringify(doc.payload)).digest('hex')) ||
    input.lines.length !== review.lines.length
  )
    throw Error('INVALID_REMITTANCE');
  const lines = review.lines.map((line, i) => {
    const source = input.lines[i]!;
    if (
      line.hold ||
      line.paid === null ||
      line.adjustment === null ||
      line.billed !== source.billedCents ||
      line.units !== source.units ||
      line.code !== source.code ||
      (line.serviceDate !== undefined && line.serviceDate !== source.serviceDate) ||
      (line.modifiers !== undefined && !isDeepStrictEqual(line.modifiers, source.modifiers))
    )
      throw Error('INVALID_REMITTANCE_LINE');
    return { billed: line.billed, paid: line.paid, adjustments: [line.adjustment] };
  });
  assertBalanced({
    amount,
    claims: [{ id: input.claimReference, billed: input.billedCents, paid: amount, lines }],
  });
}
