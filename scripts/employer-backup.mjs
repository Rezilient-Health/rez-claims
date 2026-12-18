import { createHash } from 'node:crypto';

// One consistent statement. Preserve microseconds and use UTC across clusters.
// The caller holds the expected fingerprint separately from the restored data.
export async function employerDigest(db) {
  const { rows } = await db.query(`
 SELECT jsonb_build_object(
  'version',1,
  'people',(SELECT jsonb_agg(jsonb_build_array(id,namespace,person_token,created_at AT TIME ZONE 'UTC') ORDER BY id) FROM local_claim_people),
  'links',(SELECT jsonb_agg(jsonb_build_array(id,person_id) ORDER BY id) FROM local_claims),
  'directory',(SELECT jsonb_agg(jsonb_build_array(id,group_code,revision,person_id,change,created_at AT TIME ZONE 'UTC') ORDER BY id) FROM local_employer_history),
  'audit',(SELECT jsonb_agg(jsonb_build_array(id,entity_id,actor,action,at AT TIME ZONE 'UTC') ORDER BY id)
    FROM audit_events WHERE entity='local_operations' AND action IN ('REGISTER_EMPLOYER','ADD_ROUTE','ADD_COVERAGE'))
 )::text AS snapshot`);
  return createHash('sha256').update(rows[0].snapshot).digest('hex');
}

export async function verifyEmployerDigest(db, expected) {
  if ((await employerDigest(db)) !== expected) throw Error('EMPLOYER_BACKUP_MISMATCH');
}
