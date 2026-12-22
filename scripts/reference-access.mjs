import { once } from 'node:events';
import assert from 'node:assert/strict';
import { createApiServer } from '@rez-claims/api';
import { referenceTemplate } from '@rez-claims/contracts';
import { interruptInsert } from './interrupt-insert.mjs';

export async function checkReferenceAccess(db, local, issue, verifier, grants) {
  const verify = verifier();
  const server = createApiServer(undefined, undefined, local, verify);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/api/local-references';
    const version = 'SYN-LAB-REVOKE';
    const submit = (authorization) =>
      fetch(url, {
        method: 'POST',
        headers: { authorization, 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
        body: JSON.stringify({ ...referenceTemplate, version }),
      });
    const records = async () =>
      (
        await db.query(
          "SELECT (SELECT count(*) FROM local_references WHERE version=$1)::int AS drafts, (SELECT count(*) FROM audit_events WHERE entity='local_reference' AND action='DRAFT_IMPORTED')::int AS imports",
          [version],
        )
      ).rows[0];
    const before = await records();
    let signedOut;
    assert.equal((await submit(await issue('reviewer'))).status, 403);
    for (const reason of ['logout', 'group']) {
      const token = await issue('admin');
      const actor = await verify(token);
      const grant = grants.at(-1);
      const response = await interruptInsert(
        db,
        'local_references',
        () => submit(token),
        async () => {
          if (reason === 'logout') {
            await verify.signOut(actor);
            signedOut = actor;
          } else grant.group = 'OTHER';
        },
      );
      assert.equal(await verifier()(token), null);
      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), { error: 'unauthorized' });
      assert.deepEqual(await records(), before);
    }
    const replacement = await issue('admin');
    assert.equal((await submit(replacement)).status, 200);
    assert.equal((await submit(replacement)).status, 200);
    assert.deepEqual(await records(), { drafts: 1, imports: before.imports + 1 });
    const audit = await db.query(
      "SELECT employee_id,employee_role FROM audit_events a JOIN local_references r ON r.id=a.entity_id WHERE r.version=$1 AND a.action='DRAFT_IMPORTED'",
      [version],
    );
    assert.deepEqual(audit.rows, [
      { employee_id: (await verify(replacement)).employeeId, employee_role: 'admin' },
    ]);
    return signedOut;
  } finally {
    server.close();
    server.closeAllConnections();
    await once(server, 'close');
  }
}
