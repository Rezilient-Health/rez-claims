import { readFileSync, mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { decisionLibrary, submissionTasks } from '@rez-claims/contracts';
import { inspectTestSubmissions } from '@rez-claims/x12';
import { submissionGate, correctionReview } from '@rez-claims/domain';
import { policy, schedule } from './schedule-task-fixtures.mjs';
import { testFiles } from './submission-fixtures.mjs';
const library = decisionLibrary(
  readFileSync(new URL('../docs/GUIDED_ASSISTANCE.md', import.meta.url), 'utf8'),
);
mkdirSync('.local', { recursive: true });
const dir = mkdtempSync('.local/test-837-');
const report = testFiles.map(({ name, text }) => {
  const file = name + '.837';
  writeFileSync(dir + '/' + file, text, { flag: 'wx' });
  const claims = inspectTestSubmissions(readFileSync(dir + '/' + file));
  return {
    file,
    claims: claims.map((item) => {
      const plan = submissionTasks(item, library);
      return {
        form: item.form,
        issues: item.issues,
        ...plan,
        defaultGate: submissionGate(item, plan, null, null),
        syntheticComparison: submissionGate(item, plan, policy, schedule),
        priorReview: correctionReview(item, policy, []),
      };
    }),
  };
});
writeFileSync(dir + '/tasks.json', JSON.stringify(report, null, 2));
console.log(report.length + ' synthetic files and review tasks in ' + dir);
