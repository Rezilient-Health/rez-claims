import { z } from 'zod';

const id = z.string().regex(/^SYN-[A-Z0-9_-]{1,48}$/);
const period = { start: z.iso.date(), end: z.iso.date() };
const dated = (p: { start: string; end: string }) => p.start <= p.end;
const flag = z.enum(['Y', 'N']);
const employer = z.strictObject({ employer: id, ...period }).refine(dated);
const member = z
  .strictObject({ member: id, employer: id, engaged: flag, raleigh: flag, ...period })
  .refine(dated);
const provider = z
  .strictObject({ provider: id, npi: z.string().regex(/^\d{10}$/), ...period })
  .refine(dated);

export const Roster = z
  .strictObject({
    members: z.array(member).nonempty(),
    employers: z.array(employer).nonempty(),
    providers: z.array(provider).nonempty(),
    verifiedThrough: z.iso.date().optional(),
  })
  .refine((bundle) => {
    const employers = new Set(bundle.employers.map((e) => e.employer));
    return (
      bundle.members.every((m) => employers.has(m.employer)) &&
      distinctPeriods(bundle.members, (m) => m.member) &&
      distinctPeriods(bundle.employers, (e) => e.employer) &&
      distinctPeriods(bundle.providers, (p) => p.npi)
    );
  });
export type Roster = z.infer<typeof Roster>;

function distinctPeriods<T extends { start: string; end: string }>(
  rows: T[],
  key: (row: T) => string,
) {
  const ends = new Map<string, string>();
  for (const row of [...rows].sort((a, b) => a.start.localeCompare(b.start))) {
    if ((ends.get(key(row)) ?? '') >= row.start) return false;
    ends.set(key(row), row.end);
  }
  return true;
}

export const CsvBundle = z.strictObject({
  members: z.string(),
  employers: z.string(),
  providers: z.string(),
  verifiedThrough: z.iso.date().optional(),
});
// Synthetic interchange profile: bounded tokens, fixed headers, no quoted or free-text fields.
function rows(text: string, header: string) {
  const [first, ...lines] = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n$/, '')
    .split('\n');
  if (first !== header) throw new Error('INVALID_ROSTER_HEADER');
  const keys = header.split(',');
  return lines.map((line, i) => {
    const cells = line.split(',');
    if (cells.length !== keys.length) throw new Error('INVALID_ROSTER_ROW_' + (i + 2));
    return Object.fromEntries(keys.map((key, j) => [key, cells[j]]));
  });
}
export function parseRoster(input: unknown): Roster {
  const files = CsvBundle.safeParse(input);
  if (!files.success) throw new Error('INVALID_ROSTER_FILES');
  const result = Roster.safeParse({
    ...(files.data.verifiedThrough && { verifiedThrough: files.data.verifiedThrough }),
    members: rows(files.data.members, 'member,employer,engaged,raleigh,start,end'),
    employers: rows(files.data.employers, 'employer,start,end'),
    providers: rows(files.data.providers, 'provider,npi,start,end'),
  });
  if (!result.success) throw new Error('INVALID_ROSTER_SNAPSHOT');
  return result.data;
}

// Single-provider extracts may contain competing entries. Keep them visible
// for Benefits instead of admitting them as an authoritative roster.
export function providerPeriodsCsv(text: string, billingNpi: string) {
  if (text.length > 2048) throw Error('INVALID_PROVIDER_EXTRACT');
  const entries = z.array(provider).min(1).max(3).parse(rows(text,'provider,npi,start,end'));
  if (entries.some(e=>e.npi !== billingNpi || e.provider !== entries[0]!.provider))
    throw Error('PROVIDER_MISMATCH');
  return entries.map(({start,end})=>({start,end}));
}
