import {
  SyntheticDirectory,
  SyntheticEncounter,
  SyntheticSetup,
  type Operator,
} from '@rez-claims/contracts';

// Independent dry run. A mixed batch has no default plan, contract or account.
export function syntheticRouter(input: unknown) {
  const directory = SyntheticDirectory.parse(input);
  return (request: unknown, archivedPatient?: string) => {
    const c = SyntheticEncounter.parse(request);
    const lines = c.serviceDates.map((date) => {
      const active = (r: { start: string; end: string }) => r.start <= date && date <= r.end;
      const eligible = directory.enrollments.filter(
        (e) =>
          e.group === c.group &&
          e.issuer === c.issuer &&
          e.eligibilityId === c.eligibilityId &&
          active(e),
      );
      const matches = eligible.filter((e) => e.individual === c.individual);
      const evidence = { date, rosterMatches: eligible.length, individualMatches: matches.length };
      const hold = (reason: string) => ({ ...evidence, reason });
      if (!c.issuer || !c.individual) return hold('IDENTITY_INCOMPLETE');
      if (!eligible.length) return hold('NO_ACTIVE_ENROLLMENT');
      if (matches.length !== 1)
        return hold(matches.length ? 'ENROLLMENT_AMBIGUOUS' : 'PERSON_UNVERIFIED');
      const enrollment = matches[0]!;
      // The encounter can be copied from another family member. Verify the
      // archived patient against independent dated evidence before pricing.
      if (archivedPatient !== undefined) {
        if (!enrollment.patientToken) return hold('IDENTITY_INCOMPLETE');
        if (enrollment.patientToken !== archivedPatient ||
            eligible.some(e => e.patientToken === archivedPatient && e.person !== enrollment.person))
          return hold('IDENTITY_CONFLICT');
      }
      if (c.verifiedPerson && enrollment.person !== c.verifiedPerson)
        return hold('IDENTITY_CONFLICT');
      const routes = directory.routes.filter(
        (r) =>
          r.group === c.group &&
          r.plan === enrollment.plan &&
          r.system === c.system &&
          r.location === c.location &&
          active(r),
      );
      if (routes.length !== 1) return hold(routes.length ? 'ROUTE_AMBIGUOUS' : 'ROUTE_MISSING');
      const { contract, schedule, funding } = routes[0]!;
      return {
        ...evidence,
        reason: null,
        person: enrollment.person,
        enrollment: enrollment.enrollment,
        plan: enrollment.plan,
        contract,
        schedule,
        funding,
      };
    });
    // No partial release or combining people/accounts across service dates.
    const matched = lines.filter((line) => line.reason === null);
    const reason =
      lines.find((line) => line.reason !== null)?.reason ??
      (new Set(matched.map((line) => line.person)).size !== 1
        ? 'PERSON_CHANGED'
        : new Set(matched.map((line) => line.funding)).size !== 1
          ? 'FUNDING_CHANGED'
          : null);
    if (reason)
      return {
        status: 'held' as const,
        reason,
        evidence: lines.map(({ date, rosterMatches, individualMatches, reason }) => ({
          date,
          rosterMatches,
          individualMatches,
          reason,
        })),
      };
    return { status: 'matched' as const, group: c.group, lines: matched };
  };
}

export function syntheticSetupGaps(input: unknown, role: Operator) {
  if (role !== 'admin' && role !== 'sandbox') return ['permission'];
  const setup = SyntheticSetup.parse(input);
  const missing: string[] = ['plan', 'roster', 'schedule', 'funding'].filter(
    (k) => !setup[k as keyof typeof setup],
  );
  if (setup.reportingGroup !== setup.group) missing.push('reportingGroup');
  return missing;
}

export function routingOwner(reason: string) {
  if (['ACKNOWLEDGMENT_MISMATCH', 'REFERENCE_MISMATCH', 'PATIENT_LINK_MISMATCH', 'SUBMISSION_MISMATCH',
    'DUPLICATE_EVIDENCE_MISMATCH'].includes(reason)) return 'Operations';
  return reason === 'SCHEDULE_MISMATCH' || reason.startsWith('ROUTE_')
    ? 'Pricing'
    : ['FUNDING_CHANGED', 'CONTRACT_CHANGED', 'SCHEDULE_CHANGED'].includes(reason)
      ? 'Finance'
      : 'Benefits';
}
