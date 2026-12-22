// Check the isolated copies before any application tests consume them.
import assert from 'node:assert/strict';
import { sandbox } from './lab-db.mjs';
const port = Number(process.env.CLAIMS_CI_SCHEMA_PORT);
const exists = async (db, name) =>
  (await db.query('SELECT to_regclass($1) AS relation', [name])).rows[0].relation;
await sandbox(
  async (source) => {
    const migrations = await source.db.query(
      'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name',
    );
    assert.ok(migrations.rowCount > 0);
    await source.db.query('CREATE TABLE ci_probe (id integer)');
    const copy = () =>
      sandbox(
        async (sibling) => {
          assert.notEqual(sibling.name, source.name);
          assert.equal(await exists(sibling.db, 'ci_probe'), null);
          assert.deepEqual(
            (
              await sibling.db.query(
                'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name',
              )
            ).rows,
            migrations.rows,
          );
        },
        { port },
      );
    await Promise.all([copy(), copy()]);
    await sandbox(
      async ({ db }) => {
        assert.equal(await exists(db, '_prisma_migrations'), null);
        assert.equal(await exists(db, 'audit_events'), null);
      },
      { port, migrate: false },
    );
  },
  { port },
);
console.log('Verified migration history, independent database writes and empty restore targets.');
