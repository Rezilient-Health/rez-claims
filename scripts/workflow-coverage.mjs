import { workflowIndex } from './workflow-index.mjs';
import { keys as decisions } from './analysis/guided.mjs';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import {
  recoveryActions, TimelineRequest, PostingAuditRequest, EnrollmentCommand, serviceSteps, ReportRequest, Certification, postingOutcomes,
  LabEvent, LocalCommand,
  OpsCommand,
  PlanChange,
  ReviewAction,
  SiteAction, FollowupAction, MixedReply,
  PlanStep,
  SupportStep,
  RosterStep,
  scheduleOutcomes, ScheduleCommand, ScheduleStep,
  submissionChecks,
  scenarios,
  flows,
} from '@rez-claims/contracts';
import { matchingApproval, workflows } from '../apps/api/dist/workflows.js';
const values = (schema) => schema.options ?? [schema.value];
const commands = (schema, field = 'action') =>
  schema.options.flatMap((entry) => values(entry.shape[field]));
const review = LocalCommand.options.find((s) => s.shape.action.value === 'review_update');
const investigation = LocalCommand.options.find((s) => s.shape.action.value === 'investigation_step');
const required = {
  enrollment: commands(EnrollmentCommand, 'step'),
  recovery: recoveryActions,
  clock: serviceSteps,
  audience: ReportRequest.shape.audience.options,
  certification: commands(Certification),
  posting: [...postingOutcomes, PostingAuditRequest.shape.action.value],
  benefits: commands(LabEvent, 'kind'),
  local: commands(LocalCommand),
  ops: commands(OpsCommand),
  plan: commands(PlanChange),
  site: SiteAction.options,
  followup: FollowupAction.options,
  reply:commands(MixedReply),
  demo: ReviewAction.options,
  schedule: scheduleOutcomes,
  managed: ScheduleStep.options,
  workspace:commands(ScheduleCommand),
  submission: submissionChecks,
  scenario: scenarios,
  rule: PlanStep.options,
  support: SupportStep.options,
  roster: commands(RosterStep, 'step'),
  review: [...review.shape.operation.options, TimelineRequest.shape.action.value],
  investigation: investigation.shape.step.options,
  flow: Object.keys(flows),
};
// Mermaid silently merges nodes with the same ID. Check the task and
// decision shapes used by the catalog before reviewers sign a revision.
function checkLabels({ source, id }) {
  const labels = new Map();
  for (const [, node, label] of source.matchAll(/\b([\w-]+)(\[[^\]\n]+\]|\{[^}\n]+\})/g)) {
    if (labels.has(node))
      assert.equal(label, labels.get(node), id + ' has conflicting labels for ' + node);
    labels.set(node, label);
  }
}
assert.throws(() => checkLabels({ id: 'sample', source: 'A[First] --> A[Second]' }), /conflicting labels/);
const items = await workflows();
items.forEach(checkLabels);
const proof = { revision: items[0].revision, date: '2026-01-01', decision: 'RP-0' };
assert.equal(matchingApproval(proof.revision, proof), proof);
assert.equal(matchingApproval(items[1].revision, proof), null);
assert.equal(matchingApproval(proof.revision), null);
const expected = Object.entries(required).flatMap(([prefix, keys]) =>
  keys.map((key) => prefix + '/' + key),
);
const actual = items.flatMap((item) => item.coverage);
assert.deepEqual(
  actual.filter((key) => Object.hasOwn(required, key.split('/')[0])).sort(),
  expected.sort(),
  'Update the diagram and catalog for every added or removed workflow action.',
);
assert.deepEqual(
  actual.toSorted(),
  decisions.toSorted(),
  'Map every guided decision and manual finding to exactly one workflow diagram.',
);
for (const file of await readdir('docs/workflows')) {
  if (file.endsWith('.md'))
    assert.ok(
      items.some((i) => i.file === 'docs/workflows/' + file),
      'Missing catalog entry for ' + file,
    );
}
for (const item of items) console.log(item.id, item.revision, item.approval ? 'approved' : 'pending');
console.log(items.length + ' diagrams cover ' + actual.length + ' actions, routes and cases.');
assert.ok(await readFile('docs/WORKFLOW_INDEX.md', 'utf8') === workflowIndex(items),
  'Workflow index is stale. Run npm run inventory and review the changes.');
