import { ComponentAssignment, DatedEvidence } from '@rez-claims/contracts';
import type { Pool } from 'pg';

// No connection factory or environment defaults. Only a host-provided isolated test pool.
// A complete versioned roster resolves the internal individual and subscriber separately.
export type EligibilityBinding = {
  organization: string;
  group: string;
  plan: string;
  organizationId: string;
  healthPlanId: string;
  sourceId: string;
  tpaId: string;
  eligibilityVersion: string;
  engagementVersion: string;
  verifiedThrough: string;
  engagement: DatedEvidence['engagement'];
  identities: ReadonlyArray<{
    id: string;
    eligibilityId: string;
    patientId: string;
    subscriberId: string;
    individual: string;
  }>;
  self: string;
  dependent: string;
  covered: string;
  dayBoundary: 'inclusive-midnight';
};

export function testEligibilityReader(pool: Pick<Pool, 'connect'>, input: EligibilityBinding) {
  const binding = structuredClone(input);
  return async (assignment: ComponentAssignment) => {
    const a = ComponentAssignment.parse(assignment);
    if (
      binding.dayBoundary !== 'inclusive-midnight' ||
      !binding.self ||
      !binding.dependent ||
      binding.self === binding.dependent ||
      !binding.covered ||
      binding.organization !== a.organization ||
      binding.group !== a.group ||
      binding.plan !== a.plan ||
      binding.eligibilityVersion !== a.eligibilityVersion ||
      binding.engagementVersion !== a.engagementVersion
    )
      throw Error('UNVERIFIED_SCOPE');
    const client = await pool.connect();
    let discard = false;
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const data = await client.query(
        `
       SELECT id::text, insurance_member_id, dependency_code, status::text,
         is_possible_duplicate_of IS NOT NULL AS duplicate,
         CASE WHEN start_date=date_trunc('day',start_date) THEN to_char(start_date,'YYYY-MM-DD') END AS first_day,
         CASE WHEN end_date=date_trunc('day',end_date) THEN to_char(end_date,'YYYY-MM-DD') END AS last_day
       FROM public.eligibility
       WHERE organization_id=$1::uuid AND group_id=$2 AND health_plan_id=$3::uuid
         AND eligibility_source_id=$4::uuid AND tpa_id=$5::uuid AND insurance_member_id=$6
       LIMIT 101`,
        [
          binding.organizationId,
          a.group,
          binding.healthPlanId,
          binding.sourceId,
          binding.tpaId,
          a.member,
        ],
      );
      if (data.rows.length > 100) throw Error('REVIEW_COVERAGE_VOLUME');
      const rows = data.rows.map((row) => {
        const matches = binding.identities.filter((i) => i.id === row.id);
        if (matches.length !== 1 || ![binding.self, binding.dependent].includes(row.dependency_code))
          throw Error('VERIFY_RELATIONSHIP');
        const { eligibilityId, patientId, subscriberId, individual } = matches[0]!;
        return {
          organization: a.organization,
          group: a.group,
          plan: a.plan,
          member: row.insurance_member_id,
          eligibilityId,
          patientId,
          subscriberId,
          individual,
          dependent: row.dependency_code === binding.dependent,
          start: row.first_day,
          end: row.last_day,
          duplicate: row.duplicate,
          status: row.status === binding.covered ? 'covered' : 'unknown',
        };
      });
      return DatedEvidence.parse({
        organization: a.organization,
        group: a.group,
        eligibilityVersion: binding.eligibilityVersion,
        engagementVersion: binding.engagementVersion,
        verifiedThrough: binding.verifiedThrough,
        rows,
        engagement: binding.engagement,
      });
    } finally {
      try {
        await client.query('ROLLBACK');
      } catch {
        discard = true;
      }
      client.release(discard);
      if (discard) throw Error('READ_TRANSACTION_FAILED');
    }
  };
}
