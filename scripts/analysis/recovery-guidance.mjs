import { analyze, version } from './framework.mjs';
import { codex } from './codex.mjs';

// Offline preparation only. Providers see a fixed fictional exercise, never a claim.
export const recoveryTopics = ['REUSED_CONTROL', 'UNSIGNED_HANDOFF', 'RESERVATION_IDENTITY', 'UNMATCHED_ACK',
  'NOT_ELIGIBLE_ON_DOS', 'PROVIDER_NOT_ON_LIST', 'CODE_NOT_ON_SCHEDULE'];
export async function prepareRecovery(topic, provider, signal) {
  if (!recoveryTopics.includes(topic)) throw Error('unsupported_example');
  const result = await analyze(topic, provider, 65000, signal);
  return {version, topic, result};
}

if (import.meta.main) {
  try {
    const topic = process.argv[2];
    console.log(JSON.stringify(await prepareRecovery(topic, codex)));
  } catch {
    console.error('Guidance unavailable. Keep the manual evidence review open.');
    process.exitCode = 1;
  }
}
