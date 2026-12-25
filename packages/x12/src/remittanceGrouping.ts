import { inspectEnvelope } from './envelope.js';

type Grouping = 'Confirm' | 'One claim' | 'By payment' | 'By payee';

// Synthetic comparison only. Count the entire interchange, not just the
// first ST. No partner grouping agreement or payment authority is implied.
export function compareRemittanceGrouping(bytes: Uint8Array, rule: Grouping) {
  const { segments, repetition, component } = inspectEnvelope(bytes, {
    usage: 'T', versions: ['005010X221A1'],
  });
  const traces = new Set<string>();
  const payees = new Set<string>();
  let claims = 0;
  const identifier = (s?: string) => !!s?.trim() && !s.includes(repetition) && !s.includes(component);
  for (let i = 0; i < segments.length; i++) {
    if (segments[i]![0] !== 'ST') continue;
    if (segments[i]![1] !== '835') throw Error('GROUPING_UNVERIFIED');
    let header = false, trace = '', payee = '', count = 0;
    while (segments[++i]![0] !== 'SE') {
      const [tag, qualifier, value, kind, id] = segments[i]!;
      if (tag === 'BPR') {
        if (header || !value?.trim()) throw Error('GROUPING_UNVERIFIED');
        header = true;
      } else if (tag === 'TRN') {
        if (!header || trace || qualifier !== '1' || !identifier(value))
          throw Error('GROUPING_UNVERIFIED');
        trace = value!;
      } else if (tag === 'N1' && qualifier === 'PE') {
        if (!trace || payee || !identifier(kind) || !identifier(id))
          throw Error('GROUPING_UNVERIFIED');
        payee = JSON.stringify([kind, id]);
      } else if (tag === 'CLP') {
        if (!payee || !identifier(qualifier)) throw Error('GROUPING_UNVERIFIED');
        count++;
      }
    }
    if (!count || traces.has(trace)) throw Error('GROUPING_UNVERIFIED');
    traces.add(trace);
    payees.add(payee);
    claims += count;
  }
  if (!claims) throw Error('GROUPING_UNVERIFIED');
  const matches = rule === 'Confirm' ? null :
    rule === 'One claim' ? claims === 1 :
    rule === 'By payment' ? traces.size === 1 :
    rule === 'By payee' && payees.size === 1;
  return { rule, claims, payments: traces.size, payees: payees.size, matches };
}
