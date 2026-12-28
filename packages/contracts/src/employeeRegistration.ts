import { z } from 'zod';

// Offline metadata comparison only. Source records must come from different owners.
const reference = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/);
const endpoint = z.string().max(512).refine(value => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      !url.search && !url.hash && !value.includes('?') && !value.includes('#') &&
      !value.includes('*') && url.href === value;
  } catch {
    return false;
  }
}, { abort: true });
const registration = z.strictObject({
  environment: z.enum(['rehearsal', 'test', 'production']),
  revision: reference,
  issuer: endpoint,
  clientId: reference,
  audience: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9.:/_-]{0,159}$/),
  callback: endpoint,
  signedOut: endpoint,
  employeesOnly: z.literal(true),
  assignmentRef: reference,
  provisioningRef: reference,
  rotationOwnerRef: reference,
}).refine(r => {
  const callback = new URL(r.callback);
  return callback.origin === new URL(r.signedOut).origin &&
    callback.origin !== new URL(r.issuer).origin && r.callback !== r.signedOut;
});
const recorded = z.strictObject({
  registration,
  recordRef: reference,
  recordedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});

export function compareEmployeeRegistration(expected: unknown, supplied: unknown, now = Date.now()) {
  const policy = registration.safeParse(expected);
  const record = recorded.safeParse(supplied);
  const problems: string[] = [];
  if (!policy.success) problems.push('Expected registration incomplete');
  if (!record.success) problems.push('Tenant evidence incomplete');
  if (policy.success && record.success) {
    const { recordedAt, expiresAt, registration: actual } = record.data;
    if (!Number.isFinite(now) || Date.parse(recordedAt) > now || Date.parse(expiresAt) <= now)
      problems.push('Tenant evidence outside its review window');
    for (const field of Object.keys(policy.data) as Array<keyof typeof actual>)
      if (policy.data[field] !== actual[field]) problems.push(field);
  }
  return {
    activation: 'HOLD' as const,
    next: problems.length ? 'Request corrected evidence' : 'Verify source with Security',
    problems,
  };
}
