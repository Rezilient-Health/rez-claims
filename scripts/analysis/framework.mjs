import { readFileSync } from 'node:fs';
const instructions = readFileSync(new URL('./instructions.md', import.meta.url), 'utf8');
import cases from '../../apps/web/src/reviewCases.json' with { type:'json' };
import vocabulary from '../../apps/web/src/reviewVocabulary.json' with { type:'json' };

export const version = 'claims-review-v1';
export function validate(topic, result) {
  const example = cases[topic];
  if (!Object.hasOwn(cases, topic) || !result || Object.keys(result).length !== 3 ||
      result.gap !== example.gap || !example.checks.includes(result.check) ||
      !example.process.includes(result.process)) throw Error('unverified_analysis');
  return result;
}

// Send only the selected fixed example and the complete controlled vocabulary.
// The expected answer and permitted combinations remain outside the prompt.
export async function analyze(topic, provider, timeout = 65000) {
  if (!Object.hasOwn(cases, topic)) throw Error('unsupported_example');
  const schema = {
    type: 'object', additionalProperties: false, required: Object.keys(vocabulary),
    properties: Object.fromEntries(Object.entries(vocabulary).map(([key, entries]) =>
      [key, { type: 'string', enum: [...Object.keys(entries), 'UNSURE'] }])),
  };
  const evidence = { example: cases[topic].sample, choices: structuredClone(vocabulary) };
  return runAnalysis(provider, { instructions, version, schema, evidence }, timeout,
    response => validate(topic, response));
}

// All current adapters return a flat decision with scalar fields or arrays of
// citation IDs. JSON.parse alone collapses duplicate keys and rounds numbers.
function parseDecision(text) {
  const value = JSON.parse(text, (_key, item, context) => {
    if (typeof item === 'number' &&
        (!Number.isSafeInteger(item) || context.source !== String(item))) throw Error();
    return item;
  });
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error();
  // Count field separators outside JSON strings. A nested object or repeated
  // key (including escaped spellings) adds a separator without a top-level key.
  const separators = text.replace(/"(?:[^"\\]|\\.)*"/g, '').split(':').length - 1;
  if (separators !== Object.keys(value).length) throw Error();
  return value;
}

export async function runAnalysis(provider, task, timeout, verify, parentSignal) {
  const controller = new AbortController();
  let timer, cancel;
  const signal = parentSignal ? AbortSignal.any([parentSignal, controller.signal]) : controller.signal;
  try {
    signal.throwIfAborted();
    const request = { ...task, signal };
    const deadline = new Promise((_, reject) => {
      cancel = () => reject(Error());
      signal.addEventListener('abort', cancel, { once: true });
      timer = setTimeout(() => controller.abort(), timeout);
    });
    const text = await Promise.race([provider.complete(request), deadline]);
    if (typeof text !== 'string' || Buffer.byteLength(text) > 512) throw Error();
    return verify(parseDecision(text));
  } catch {
    throw Error('analysis_unavailable');
  } finally {
    clearTimeout(timer);
    if (cancel) signal.removeEventListener('abort', cancel);
  }
}
