import { readFileSync } from 'node:fs';
import { ManagedSettings, decisionLibrary } from '@rez-claims/contracts';
import type { ClaimRoute } from '@rez-claims/x12';
import { createScheduleTasks } from './scheduleTasks.js';

export const managedTestRoute: ClaimRoute = {
  usage: 'T',
  direction: 'inbound',
  interchangeVersion: '00501',
  sender: { qualifier: 'ZZ', interchangeId: 'SYN-PARTNER', applicationId: 'SYN-INBOX' },
  receiver: { qualifier: 'ZZ', interchangeId: 'SYN-REZ', applicationId: 'SYN-CLAIMS' },
  guides: [
    { group: 'HC', version: '005010X222A1', format: '837P' },
    { group: 'HC', version: '005010X223A2', format: '837I' },
  ],
};
export function managedRuntime(
  url: string,
  source: unknown,
  read: (hash: string) => Promise<Uint8Array | null>,
  sourceKey?: import('node:crypto').KeyObject,
) {
  const config = ManagedSettings.parse(source);
  const { organization, group } = config.profiles[0]!;
  const assignments = new Map(config.receipts.map((r) => [r.id + '/' + r.ordinal, r]));
  const tasks = createScheduleTasks(
    url,
    decisionLibrary(readFileSync('docs/GUIDED_ASSISTANCE.md', 'utf8')),
    async (id, ordinal) => {
      const assignment = assignments.get(id + '/' + ordinal);
      const unpaid = assignment?.unpaidOriginal;
      if (unpaid)
        return {
          history: [
            {
              organization,
              group,
              form: unpaid.form,
              payerControl: unpaid.payerControl,
              claimId: unpaid.original,
              payment: unpaid.payment,
              remit: unpaid.remit,
              verified: true,
            },
          ],
        };
      const prior = assignment?.prior;
      if (!prior) return { history: [] };
      return {
        history: [
          {
            organization,
            group,
            form: prior.form,
            payerControl: prior.payerControl,
            claimId: prior.original,
            payment: prior.bank.state,
            remit: prior.acknowledged ? 'ACKNOWLEDGED' : 'SENT',
            verified: true,
          },
        ],
        settlement: {
          ...(prior.correctionFiles &&
          prior.correctionFiles.submittedReference === prior.submittedReference &&
          prior.correctionFiles.provider === prior.provider &&
          prior.correctionFiles.billed === prior.billed
            ? { correctionFiles: prior.correctionFiles }
            : {}),
          ...(prior.posting ? { posting: prior.posting } : {}),
          original: prior.original,
          expected: prior.expected,
          acknowledged: prior.acknowledged,
          bank: prior.bank,
          report: {
            issues: prior.issues,
            evidence: { trace: prior.trace, payment: prior.payment, paid: prior.paid },
          },
        },
      };
    },
    assignments,
    config.guidance,
    sourceKey,
  );
  const workspace = tasks.workspace({
    profiles: config.profiles,
    finance: config.finance,
    testMailbox: config.testMailbox,
    intakeResends: config.intakeResends,
    intakeEvidence: config.intakeEvidence,
    route: managedTestRoute,
    readVerifiedArchive: read,
    assignments,
  });
  return {
    sessions: tasks.sessions,
    workspace,
    organization,
    group,
    close: tasks.close,
    receipts: config.receipts,
  };
}
