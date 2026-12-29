import { claimsAdapter } from './claimsAdapter.js';
import { PrismaClient } from './generated/prisma/client.js';
export function stripeWorkspace(url: string) {
  const db = new PrismaClient({ adapter: claimsAdapter(url) });
  return {
    merchants: db.sandbox_merchants,
    orders: db.sandbox_orders,
    events: db.sandbox_events,
    close: () => db.$disconnect(),
  };
}
