// Count both delivery routes before verifying ownership. An unexpected entry
// for the same document must remain visible even if its entity was changed.
export const publicationFields = {
  entity: true, entity_id: true, actor: true, action: true, employee_id: true, employee_role: true,
} as const;

export type PublicationAudit = {
  entity: string;
  entity_id: string;
  actor: string;
  action: string;
  employee_id: string | null;
  employee_role: string | null;
};

export function workerPublication(records: PublicationAudit[], s3: boolean) {
  const [event] = records;
  return records.length === 1 && event?.entity === 'local_document' &&
    event.actor === 'worker' && event.employee_id === null && event.employee_role === null &&
    event.action === (s3 ? 'S3_DEMO_PICKUP' : 'LOCAL_PUBLICATION');
}
