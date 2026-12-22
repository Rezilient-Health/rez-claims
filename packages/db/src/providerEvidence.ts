import type { ProcessingPolicy } from '@rez-claims/contracts';
import { providerParticipation } from '@rez-claims/domain';
import type { inspectTestSubmissions } from '@rez-claims/x12';

// Preserve field order for archived task fingerprints.
export function providerEvidence(
  item: ReturnType<typeof inspectTestSubmissions>[number],
  policy: ProcessingPolicy,
  archive: string,
  assignmentHash?: string,
) {
  const roster = policy.providerRoster;
  if (!roster) throw Error('UNVERIFIED_PROVIDER_SOURCE');
  const comparison = providerParticipation(item, policy.organization, roster);
  if (!('findings' in comparison) || !comparison.findings.length)
    throw Error('UNVERIFIED_PROVIDER_SOURCE');
  const matched = comparison.findings.every((f) => f.result === 'Matched');
  return {
    owner: 'benefits',
    organization: policy.organization,
    group: policy.group,
    archive: archive,
    form: item.form,
    ...(assignmentHash && { assignmentHash }),
    participation: {
      version: roster.version,
      through: roster.verifiedThrough,
      matched,
      findings: comparison.findings,
    },
    lines: item.lines.map((l) => ({
      line: l.number,
      billedCents: l.cents,
      units: l.units,
      dates: l.dates,
    })),
    gate: {
      reason: 'PROVIDER_REVIEW',
      status: 'HELD',
      paymentAllowed: false,
      line: null,
      matches: [],
    },
  };
}
