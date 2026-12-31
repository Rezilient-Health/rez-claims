import type { CaseRow } from './operations.js';
import type { PaymentSetupBoard } from './paymentSetup.js';

// Filtering has no authority to bind a payment. A sandbox grant is specific to
// one submission, even if another claim shares the patient, group or run.
export function financeOrganizations(rows: CaseRow[], board: PaymentSetupBoard) {
  const labels = new Map<string,string>();
  const keys = new Map<string,string>();
  const sources = new Map<string,PaymentSetupBoard>();
  const grants = new Map<string,PaymentSetupBoard>();
  for (const route of board) {
    if (!route.stripe || !(route.current || route.stripe.bound)) continue;
    const id = route.account + '/' + route.stripe.claim;
    grants.set(id, [...grants.get(id) ?? [], route]);
  }
  for (const row of rows) {
    if (row.claim !== 'APPROVED') continue;
    const matches = grants.get(row.batch + '/' + row.id);
    const route = matches?.length === 1 ? matches[0] : undefined;
    const group = row.financeGroup?.id ?? (row.coverageLabel?.startsWith('SYN-') ? row.coverageLabel : undefined);
    let key = 'unassigned';
    let label = 'Organization unverified';
    if (!row.patientLinkProblems?.length && !row.submissionIssue) {
      if (route?.stripe && (!group || group === route.provisionedGroup)) {
        key = ['payer',route.organization,route.provisionedGroup,route.stripe.payer].join('/');
        label = [route.stripe.payer,route.provisionedGroup,route.organization].filter(Boolean).join(' · ');
        if (route.current && route.available && route.stripe.enabled)
          sources.set(key,[...sources.get(key) ?? [],route]);
      } else if (!matches && group) {
        key = 'group/' + group;
        label = [row.financeGroup?.name ?? row.groupName,group].filter(Boolean).join(' · ');
      }
    }
    labels.set(key,label);
    keys.set(row.id,key);
  }
  return { labels, keys, sources };
}
