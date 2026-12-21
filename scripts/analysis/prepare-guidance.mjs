import { pathToFileURL } from 'node:url';
import { investigateRate } from './rate-lab.mjs';
import { codex } from './codex.mjs';
import { PricingGuide } from '@rez-claims/contracts';

// Runs only against the shared lab questions. The production-facing process
// has no credential, model dependency, prompt input or access to the CLI.
export async function prepareGuidance(provider) {
  const signed = await investigateRate('signed', provider);
  const missing = await investigateRate('missing', provider);
  return PricingGuide.parse({
    version: 'guided-claims-v1',
    provider: provider.name,
    signed: {
      kind: signed.kind,
      action: signed.action,
      citations: signed.citations,
      gaps: signed.gaps,
    },
    missing: {
      kind: missing.kind,
      action: missing.action,
      citations: missing.citations,
      gaps: missing.gaps,
    },
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await prepareGuidance(codex)));
  } catch {
    console.error('Guidance unavailable. Keep manual review enabled.');
    process.exitCode = 1;
  }
}
