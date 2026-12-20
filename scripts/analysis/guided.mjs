import { decisionLibrary } from '@rez-claims/contracts';
// Offline evaluation only. No network, provider invocation, claim writes or command authority.
import { readFileSync } from 'node:fs';
import { z } from 'zod';

const text = readFileSync(new URL('../../docs/GUIDED_ASSISTANCE.md', import.meta.url), 'utf8');
const instructions = text
  .split('## Instructions for one decision\n')[1]
  .split('## Orchestrator policy')[0]
  .trim();
const library = decisionLibrary(text);
export const { keys, instruction } = library;
export function guide(key, input) {
  const { enabled, inspected, ...facts } = input;
  const decision = library.decide(key, facts);
  if (
    enabled !== true ||
    inspected !== false ||
    !('canCompare' in decision) ||
    !decision.canCompare
  )
    return decision;
  const { owner, question, evidence } = decision;
  return {
    kind: 'COMPARE',
    owner,
    manual: decision,
    task: {
      instructions,
      question,
      sources: evidence.map((label, i) => ({ slot: i + 1, label, state: facts.facts[i] })),
    },
  };
}

// Strict comparison protocol. The caller supplies a freshly authorized snapshot.
// Slots carry only classifications here. A real document interpreter is outside this lab.
export function evaluate(key, input, response) {
  const decision = guide(key, input);
  if (decision.kind !== 'COMPARE') return decision;
  const { owner, missing, next, evidence } = instruction(key);
  const manual = decision.manual;
  const slot = z.int().min(1).max(evidence.length);
  const parsed = z
    .strictObject({
      finding: z.enum(['SUPPORTS', 'CONFLICT', 'INSUFFICIENT']),
      citations: z.array(slot).min(1),
      gaps: z.array(slot),
    })
    .safeParse(response);
  if (!parsed.success) return manual;
  const { finding, citations, gaps } = parsed.data;
  const all = [...citations, ...gaps];
  if (
    new Set(all).size !== evidence.length ||
    all.length !== evidence.length ||
    (finding === 'INSUFFICIENT') !== !!gaps.length
  )
    return manual;
  return {
    kind: finding === 'SUPPORTS' ? 'HUMAN_REVIEW' : finding,
    owner,
    action: finding === 'SUPPORTS' ? next : missing,
    citations: citations.map((i) => evidence[i - 1]),
    gaps: gaps.map((i) => evidence[i - 1]),
  };
}

// Read the structured comparison, never the scenario name or free-form error text.
// In particular, zero paid on an 835 is not proof of a zero fee schedule entry.
export function remittanceChecks(report) {
  const codes = new Set();
  const rows = report.rows ?? [report];
  if (report.rows && report.payment !== report.total) codes.add('payment');
  for (const row of rows) {
    if (row.submitted > 1 || row.reported > 1) {
      codes.add('duplicate');
      continue;
    }
    if (row.submitted === 0 || row.reported === 0) {
      codes.add('missing');
      continue;
    }
    if (!row.parties) {
      codes.add('reference');
      continue;
    }
    const identity = row.parties.checks.filter((c) => !c.matches);
    if (identity.length) {
      for (const c of identity) codes.add(c.role);
      continue;
    }
    const e = row.evidence;
    if (!e) {
      codes.add('line');
      continue;
    }
    if (e.payment !== undefined && e.payment !== e.paid) codes.add('payment');
    const c = e.charges;
    if (c.claim !== c.submitted || c.reported !== c.services || c.claim !== c.reported)
      codes.add('charge');
    if (e.rows.reduce((sum, l) => sum + l.r.paid, 0) !== e.paid) codes.add('line-payment');
    if (e.rows.reduce((sum, l) => sum + l.r.costShare, 0) !== e.costShare)
      codes.add('responsibility');
    for (const { line, r, difference } of e.rows) {
      if (line.code !== r.code || line.revenue !== r.revenue) codes.add('service');
      if (line.units !== r.units) codes.add('units');
      if (line.date !== r.date) codes.add('date');
      if (line.billed !== r.billed) codes.add('charge');
      if (difference) codes.add('adjustment');
    }
  }
  if (!codes.size) {
    if (!rows.length || rows.some((r) => r.issues.length) || report.balanced === false)
      throw Error('Unclassified discrepancy');
    codes.add('balanced');
  }
  return [...codes].map((code) => ({ code, ...instruction('edi/' + code) }));
}
