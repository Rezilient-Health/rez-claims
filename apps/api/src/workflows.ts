import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { z } from 'zod';

const root = new URL('../../../', import.meta.url);
const catalog = z
  .array(
    z.strictObject({
      id: z.string().regex(/^[a-z][a-z0-9-]*$/),
      title: z.string().min(1),
      stage: z.string().min(1),
      file: z.string().regex(/^(README|docs\/(workflows\/)?[A-Za-z0-9_-]+)\.md$/),
      coverage: z.array(z.string().min(1)),
    }),
  )
  .min(1);
const label = z.string().trim().min(1);
const guides = z.record(
  z.string(),
  z.strictObject({
    group: label,
    summary: label,
    steps: z.array(z.tuple([label, label, label])).length(3),
    question: label,
    yes: label,
    no: label,
    evidence: z.array(label).length(3),
  }),
);
const approvals = z.record(
  z.string(),
  z.strictObject({
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    date: z.iso.date(),
    decision: z.string().regex(/^RP-\d+$/),
  }),
);

export function matchingApproval(revision: string, record?: z.infer<typeof approvals>[string]) {
  return record?.revision === revision ? record : null;
}

export async function workflows() {
  const items = catalog.parse(
    JSON.parse(await readFile(new URL('docs/workflows/catalog.json', root), 'utf8')),
  );
  const signed = approvals.parse(
    JSON.parse(await readFile(new URL('docs/workflows/approvals.json', root), 'utf8')),
  );
  const guidebook = guides.parse(
    JSON.parse(await readFile(new URL('docs/workflows/guides.json', root), 'utf8')),
  );
  const ids = new Set(items.map((i) => i.id));
  if (
    ids.size !== items.length ||
    Object.keys(guidebook).length !== ids.size ||
    items.some((i) => !Object.hasOwn(guidebook, i.id)) ||
    Object.keys(signed).some((id) => !ids.has(id))
  )
    throw Error('INVALID_CATALOG');
  return Promise.all(
    Object.entries(guidebook).map(async ([id, guide]) => {
      const item = items.find((i) => i.id === id)!;
      const markdown = await readFile(new URL(item.file, root), 'utf8');
      const source = markdown
        .match(/^```mermaid\r?\n(flowchart [\s\S]*?)\r?\n```/m)?.[1]
        ?.replaceAll('\r\n', '\n');
      if (!source?.includes('-->') || /^\s*(click|%%\{)/im.test(source))
        throw Error('INVALID_DIAGRAM ' + item.id);
      const revision = createHash('sha256')
        .update(JSON.stringify({ item, source, guide }))
        .digest('hex');
      const record = signed[item.id];
      return { ...item, guide, source, revision, approval: matchingApproval(revision, record) };
    }),
  );
}
