import { Reference, ReferenceDraft, referenceTemplate } from './reference.js';
const header = 'id,setting,codeStart,codeEnd,modifiers,basis,rateCents,percentBps';
export function rateCsv(input: Reference) {
  return [
    header,
    ...input.entries.map((e) =>
      [
        e.id,
        e.setting,
        e.codeStart,
        e.codeEnd,
        e.modifiers.join('+'),
        e.basis,
        e.rateCents,
        e.percentBps,
      ].join(','),
    ),
  ].join('\n');
}
export function parseRateCsv(text: string) {
  const [first, ...lines] = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n$/, '')
    .split('\n');
  if (first !== header || !lines.length || lines.length > 300)
    throw Error('Use the template header and one to 300 synthetic rate rows.');
  const entries = lines.map((line, i) => {
    const fields = line.split(',');
    const [id, setting, codeStart, codeEnd, modifiers, basis, rate, percent] = fields;
    if (fields.length !== 8 || ![rate, percent].every((v) => /^\d*$/.test(v!)))
      throw Error('Check rate row ' + (i + 2) + '. Use integer cents or basis points.');
    return {
      id,
      setting,
      codeStart,
      codeEnd,
      codeSystem: 'SYN',
      modifiers: modifiers ? modifiers.split('+') : [],
      basis,
      rateCents: rate === '' ? null : Number(rate),
      percentBps: percent === '' ? null : Number(percent),
    };
  });
  const checked = ReferenceDraft.safeParse({ ...referenceTemplate, entries });
  if (!checked.success) {
    const issue = checked.error.issues[0];
    const index = issue?.path[1];
    if (typeof index === 'number' && issue?.code === 'custom' && issue.path[2] === 'codeEnd')
      throw Error('Check rate row ' + (index + 2) + '. ' + issue.message);
    throw Error('Check rate IDs, code ranges, modifiers and amounts. Use SYN identifiers only.');
  }
  return checked.data.entries;
}
