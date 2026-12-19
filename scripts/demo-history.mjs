import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { replayPreview } from '@rez-claims/api';

// The API owns this volume. Never mount it writable in a second process.
// Keep the output in memory and suppress Docker error objects containing stdout.
const readHistory = `
  const fs = require('node:fs');
  if (process.env.CLAIMS_DATA_MODE !== 'synthetic' || process.env.CLAIMS_ENV !== 'local')
    process.exit(1);
  const file = '/app/.local/review/review-history.json';
  if (!fs.lstatSync(file).isFile()) process.exit(1);
  process.stdout.write(fs.readFileSync(file));
`;

export function readSaved() {
  return execFileSync(
    'docker',
    ['compose', '--profile', 'app', 'exec', '-T', 'api', 'node', '-e', readHistory],
    {
      timeout: 15000,
      maxBuffer: 32 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
}

async function readActive() {
  const response = await fetch('http://127.0.0.1:4311/api/preview', {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error();
  return response.json();
}

export async function verifyDemoHistory(expected, saved = readSaved, active = readActive) {
  let step = 'fingerprint';
  try {
    if (expected !== undefined && !/^[a-f0-9]{64}$/.test(expected)) throw Error();
    step = 'journal_read';
    const bytes = await saved();
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    step = 'fingerprint';
    if (expected !== undefined && sha256 !== expected) throw Error();
    step = 'journal_replay';
    const contents = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const rows = replayPreview(contents);
    const events = JSON.parse(contents);
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const event of events) {
      const { transition, ...projected } = byId.get(event.id).history[event.revision];
      if (!transition || !isDeepStrictEqual(projected, event)) throw Error();
    }
    // Generated events must be an intact initial fixture sequence. A submitted
    // decision cannot be relabeled as automation even if both copies agree.
    step = 'fixture_provenance';
    for (const initial of replayPreview('[]')) {
      const history = byId.get(initial.id).history;
      const generated = history.filter((event) => event.generated);
      if (generated.length && !isDeepStrictEqual(generated, initial.history)) throw Error();
    }
    step = 'preview_read';
    const live = await active();
    step = 'journal_reread';
    const after = await saved();
    step = 'journal_changed';
    if (!bytes.equals(after)) throw Error();
    step = 'preview_mismatch';
    if (!isDeepStrictEqual(rows, live)) throw Error();
    const generated = events.filter((e) => e.generated).length;
    return {
      verified: true,
      claims: rows.length,
      savedActions: events.length - generated,
      savedGeneratedSteps: generated,
      unsavedFixtureSteps: rows.reduce((n, c) => n + c.history.length, 0) - events.length,
      sha256,
    };
  } catch {
    return { verified: false, step };
  }
}

if (import.meta.main) {
  const result =
    process.argv.length > 3
      ? { verified: false, step: 'arguments' }
      : await verifyDemoHistory(process.argv[2]);
  console.log(JSON.stringify(result));
  if (!result.verified) process.exitCode = 1;
}
