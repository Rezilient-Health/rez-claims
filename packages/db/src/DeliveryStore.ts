import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Prisma } from './generated/prisma/client.js';

type Controls = { interchange: string; group: string; transaction: string };
type Intent = Controls & { id: string; sha256: string; size: number };
type Response = { result: 'ACCEPTED' | 'REJECTED' } & (
  { kind: 'TA1'; interchange: string } | ({ kind: '999' } & Controls)
);
const token = (s: string) => typeof s === 'string' && /^SYN-[A-Za-z0-9-]{1,64}$/.test(s);
function audit(tx: Prisma.TransactionClient, id: string, action: string) {
  return tx.audit_events.create({
    data: { entity: 'outbound_file', entity_id: id, actor: 'system', action },
  });
}

// Local transport evidence only. Controls are opaque test correlations, not partner values.
export function createDeliveryStore(url: string) {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  return {
    async prepare(i: Intent) {
      if (
        !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(i.id) ||
        ![i.group, i.transaction, i.interchange].every(token) ||
        !/^[a-f0-9]{64}$/.test(i.sha256) ||
        !Number.isInteger(i.size) ||
        i.size <= 0 ||
        i.size > 2147483647
      )
        throw new Error('INVALID_DELIVERY');
      return db.$transaction(async (tx) => {
        const data = {
          id: i.id,
          kind: 'SYNTHETIC',
          object_key: i.id + '.txt',
          sha256: i.sha256,
          size: i.size,
          interchange: i.interchange,
          group_control: i.group,
          transaction_control: i.transaction,
        };
        const [row] = await tx.outbound_files.createManyAndReturn({
          data: [data],
          skipDuplicates: true,
        });
        if (row) await audit(tx, i.id, 'DELIVERY_PREPARED');
        const stored = row ?? (await tx.outbound_files.findUnique({ where: { id: i.id } }));
        if (
          !stored ||
          stored.sha256 !== i.sha256 ||
          stored.size !== i.size ||
          stored.interchange !== i.interchange ||
          stored.group_control !== i.group ||
          stored.transaction_control !== i.transaction
        )
          throw new Error('DELIVERY_CONFLICT');
        return { key: stored.object_key, delivered: !!stored.delivered_at };
      });
    },
    async confirm(id: string, stored: { key: string; sha256: string; size: number }) {
      await db.$transaction(async (tx) => {
        const match = { id, object_key: stored.key, sha256: stored.sha256, size: stored.size };
        const changed = await tx.outbound_files.updateMany({
          where: { ...match, delivered_at: null },
          data: { delivered_at: new Date() },
        });
        if (changed.count) await audit(tx, id, 'DELIVERY_CONFIRMED');
        else if (!(await tx.outbound_files.findFirst({ where: match })))
          throw new Error('DELIVERY_MISMATCH');
      });
    },
    async acknowledge(r: Response) {
      if (
        !token(r.interchange) ||
        !['ACCEPTED', 'REJECTED'].includes(r.result) ||
        !['TA1', '999'].includes(r.kind) ||
        (r.kind === '999' && (!token(r.group) || !token(r.transaction)))
      )
        throw new Error('INVALID_RESPONSE');
      return db.$transaction(async (tx) => {
        const row = await tx.outbound_files.findUnique({ where: { interchange: r.interchange } });
        if (
          !row ||
          !row.delivered_at ||
          (r.kind === '999' &&
            (r.group !== row.group_control || r.transaction !== row.transaction_control))
        )
          throw new Error('UNMATCHED_RESPONSE');
        const changed = await tx.outbound_files.updateMany({
          where: { id: row.id, ack_state: 'PENDING' },
          data: { ack_state: r.result, ack_kind: r.kind, ack_at: new Date() },
        });
        if (changed.count) await audit(tx, row.id, 'RESPONSE_' + r.result);
        else if (
          !(await tx.outbound_files.findFirst({
            where: { id: row.id, ack_state: r.result, ack_kind: r.kind },
          }))
        )
          throw new Error('CONFLICTING_RESPONSE');
        return row.id;
      });
    },
    overdue: (cutoff: Date) =>
      db.outbound_files.findMany({
        where: { ack_state: 'PENDING', delivered_at: { lte: cutoff } },
        select: { id: true, delivered_at: true },
      }),
    close: () => db.$disconnect(),
  };
}
