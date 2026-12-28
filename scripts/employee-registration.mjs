import { readFileSync } from 'node:fs';
import { compareEmployeeRegistration } from '@rez-claims/contracts';

// No network calls, persisted configuration, or input values in output.
try {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  if (!input || Object.keys(input).sort().join(',') !== 'expected,supplied')
    throw Error();
  const review = compareEmployeeRegistration(input.expected, input.supplied);
  console.log(JSON.stringify(review, null, 2));
  if (review.problems.length) process.exitCode = 1;
} catch {
  console.error('Expected registration and tenant evidence as one JSON object.');
  process.exitCode = 1;
}
