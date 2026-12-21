import { IdentityEvidence, IdentityScope } from '@rez-claims/contracts';

// The platform has no configured MPI adapter. A future trusted host supplies evidence
// through this read-only interface. Review cannot link people or determine a payer.
export interface IdentityEvidenceReader {
  read(request: Readonly<IdentityScope>): Promise<unknown>;
}
export async function reviewIdentity(input: IdentityScope | null, reader?: IdentityEvidenceReader) {
  if (!reader) return { status: 'disconnected' } as const;
  if (!input) return { status: 'authority required' } as const;
  const scope = IdentityScope.safeParse(input);
  if (!scope.success) return { status: 'invalid request' } as const;
  const request = Object.freeze(scope.data);
  try {
    const result = IdentityEvidence.safeParse(await reader.read(request));
    if (!result.success) return { status: 'invalid evidence' } as const;
    const { authority, patientId, revision, serviceDate, candidates } = result.data;
    if (
      authority !== request.authority ||
      patientId !== request.patientId ||
      revision !== request.revision ||
      serviceDate !== request.serviceDate
    )
      return { status: 'scope mismatch' } as const;
    const active = candidates.filter((r) => r.start <= serviceDate && serviceDate <= r.end);
    if (active.length > 1) return { status: 'ambiguous' } as const;
    const candidate = active[0];
    if (!candidate) return { status: 'no dated candidate' } as const;
    return { status: 'manual review', request, candidate } as const;
  } catch {
    return { status: 'unavailable' } as const;
  }
}
