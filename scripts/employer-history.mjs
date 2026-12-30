import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApiServer } from '@rez-claims/api';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

await browserSandbox((lab) =>
  stage(lab, 1, async ({ store, ids: [batch] }) => {
    const [before] = await store.list(undefined, batch);
    const server = createApiServer(undefined, undefined, store, 'admin');
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const root = 'http://127.0.0.1:' + server.address().port + '/api/';
      const post = async (body) => {
        const res = await fetch(root + 'operations', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-synthetic-run': '1' },
          body: JSON.stringify(body),
        });
        await res.arrayBuffer();
        return res.status;
      };
      const group = 'SYN-A',
        other = 'SYN-B';
      const base = {
        action: 'register_employer',
        groupName: 'Example Health',
        group,
        revision: 0,
        issuer: 'SYN-I',
        roster: 'SYN-R',
      };
      const route = {
        action: 'add_route',
        group,
        revision: 1,
        system: 'SYN-X',
        location: 'SYN-N',
        schedule: 'SYN-V1',
        contract: 'SYN-C',
        funding: 'SYN-F',
        plan: 'SYN-P',
        start: '2026-01-01',
        end: '2026-12-31',
      };
      for (const event of [base, route]) {
        assert.deepEqual(
          await Promise.all([post(event), post({ ...event, group: other })]),
          [200, 200],
        );
      }
      const terms = ['professional', 'facility', 'multi-line'].map((scenario, i) => ({
        action: 'add_coverage',
        group: i === 2 ? other : group,
        revision: 2,
        plan: route.plan,
        start: route.start,
        end: route.end,
        eligibilityId: 'SYN-FAMILY',
        individual: 'SYN-' + i,
        personId: before.claims.find((c) => c.scenario === scenario).personId,
      }));
      const statuses = await Promise.all(terms.map(post));
      assert.deepEqual(statuses.slice(0, 2).sort(), [200, 409]);
      assert.equal(statuses[2], 200);
      const winner = terms[statuses.indexOf(200)],
        loser = terms[statuses.indexOf(409)];
      const read = async () => {
        const response = await fetch(root + 'employers');
        assert.equal(response.status, 200);
        return (await response.json()).history;
      };
      const expected = [
        base,
        route,
        winner,
        { ...base, group: other },
        { ...route, group: other },
        terms[2],
      ];
      const named = (await store.overview(true)).rows.filter(c => c.groupName);
      assert.ok(named.some(c => c.coverageLabel === group));
      assert.ok(named.some(c => c.coverageLabel === other));
      assert.ok(named.every(c => c.groupName === base.groupName));
      assert.ok((await store.overview()).rows.every(c => !c.groupName));
      const saved = await read();
      assert.deepEqual(
        saved.map((r) => r.change),
        expected,
      );
      const verifyAudit = async (history) => {
        const { rows } = await lab.db.query(
          "SELECT entity_id,actor,action FROM audit_events WHERE entity='local_operations' AND action IN ('REGISTER_EMPLOYER','ADD_ROUTE','ADD_COVERAGE') ORDER BY entity_id",
        );
        assert.deepEqual(
          rows,
          history
            .map((e) => ({
              entity_id: e.id,
              actor: 'simulated admin',
              action: e.change.action.toUpperCase(),
            }))
            .sort((a, b) => a.entity_id.localeCompare(b.entity_id)),
        );
        const links = await lab.db.query(
          'SELECT id,group_code,revision,person_id FROM local_employer_history ORDER BY group_code,revision',
        );
        assert.deepEqual(
          links.rows,
          history.map((e) => ({
            id: e.id,
            group_code: e.change.group,
            revision: e.change.revision,
            person_id: e.change.personId ?? null,
          })),
        );
      };
      await verifyAudit(saved);
      assert.equal(await post(loser), 409);
      assert.equal(await post({ ...winner, revision: 3 }), 409);
      assert.equal(await post({ ...loser, revision: 3, end: '2027-01-01' }), 409);
      assert.deepEqual(await read(), saved);
      await verifyAudit(saved);
      // The same UUID with a new eligibility reference is still the same person.
      const repeated = { ...winner, revision: 3, eligibilityId: 'SYN-NEW',
        personId: winner.personId.toUpperCase() };
      assert.equal(await post(repeated), 409);
      assert.deepEqual(await read(), saved);
      await verifyAudit(saved);
      const retry = { ...loser, revision: 3 };
      assert.equal(await post({ ...retry, personId: retry.personId.toUpperCase() }), 200);
      const stored = await lab.db.query(
        "SELECT change->>'personId' AS person FROM local_employer_history WHERE group_code=$1 AND revision=3",
        [group],
      );
      assert.equal(stored.rows[0].person, retry.personId);
      const final = await read();
      expected.splice(3, 0, retry);
      assert.deepEqual(
        final.map((e) => e.change),
        expected,
      );
      assert.deepEqual(
        final.filter((e) => e.change.group === other),
        saved.filter((e) => e.change.group === other),
      );
      await verifyAudit(final);
      const verifyHold = async () => {
        const directory = await fetch(root + 'employers');
        assert.equal(directory.status, 409);
        assert.deepEqual(await directory.json(), { error: 'employer_history' });
        for (const path of ['registered-report', 'registered-report.csv']) {
          const response = await fetch(root + path + '?batch=' + batch);
          assert.equal(response.status, 409);
          assert.deepEqual(await response.json(), { error: 'unverified_totals' });
        }
        const attempt = await post({ ...route, revision: 4, location: 'SYN-BACKUP' });
        assert.equal(attempt, 409);
        const rows = (await store.overview(true)).rows;
        assert.equal(rows.length, 14);
        assert.ok(rows.every(c => !c.groupName));
        assert.ok(rows.every((c) => c.coverageLabel === 'Coverage needs verification'));
        const [run] = await store.list(undefined, batch, true);
        assert.ok(run.claims.every((c) => c.coverageLabel === 'Coverage needs verification'));
        assert.deepEqual((await store.list(undefined, batch))[0], before);
      };
      const id = final[3].id;
      const alter = async (sql, params = [id]) =>
        assert.equal((await lab.db.query(sql, params)).rowCount, 1);
      // Previously stored uppercase UUIDs must still identify the same patient.
      await alter("UPDATE local_employer_history SET change=jsonb_set(change,'{personId}',to_jsonb(upper(person_id::text))) WHERE id=$1");
      assert.deepEqual(await read(), final);
      assert.equal(await post({ ...retry, revision: 4, individual: 'SYN-OTHER' }), 409);
      await verifyAudit(final);
      await alter("UPDATE local_employer_history SET change=jsonb_set(change,'{personId}',to_jsonb(person_id::text)) WHERE id=$1");
      // A restored overlap must stay blocked even with a distinct individual reference.
      const restorePerson = (person) => alter(
        `UPDATE local_employer_history SET person_id=$2::uuid,
          change=jsonb_set(change,'{personId}',to_jsonb(upper($2::uuid::text))) WHERE id=$1`,
        [id, person],
      );
      await restorePerson(winner.personId);
      await verifyHold();
      await restorePerson(retry.personId);
      assert.deepEqual(await read(), final);
      await alter("UPDATE audit_events SET actor='unexpected' WHERE entity_id=$1");
      await verifyHold();
      await alter("UPDATE audit_events SET actor='simulated admin' WHERE entity_id=$1");
      await alter("UPDATE audit_events SET action='OTHER' WHERE entity_id=$1");
      await verifyHold();
      await alter("UPDATE audit_events SET action='ADD_COVERAGE' WHERE entity_id=$1");
      const duplicate = await lab.db.query(
        'INSERT INTO audit_events(actor,entity,entity_id,action) SELECT actor,entity,entity_id,action FROM audit_events WHERE entity_id=$1 RETURNING id',
        [id],
      );
      await verifyHold();
      await alter('DELETE FROM audit_events WHERE id=$1', [duplicate.rows[0].id]);
      await alter(
        "UPDATE local_employer_history SET change=change || jsonb_build_object('end','2027-01-01') WHERE id=$1",
      );
      await verifyHold();
      await alter('UPDATE local_employer_history SET change=$2 WHERE id=$1', [id, final[3].change]);
      await lab.db.query(
        'CREATE TEMP TABLE saved_term AS SELECT * FROM local_employer_history WHERE id=$1',
        [id],
      );
      await alter('DELETE FROM local_employer_history WHERE id=$1');
      await verifyHold();
      await alter('INSERT INTO local_employer_history SELECT * FROM saved_term', []);
      assert.deepEqual(await read(), final);
      await verifyAudit(final);
      assert.equal((await fetch(root + 'registered-report?batch=' + batch)).status, 200);
      assert.equal(
        (await store.list(undefined, batch, true))[0].claims.find(
          (c) => c.personId === winner.personId,
        ).coverageLabel,
        group,
      );
      console.log(
        'Six employer evidence faults blocked setup and registered reports while preserving claim review. Original evidence recovered.',
      );
      assert.deepEqual((await store.list(undefined, batch))[0], before);
      console.log(
        'Concurrent enrollments, independent groups, rejected writes, retry, seven exact audit links and original run passed.',
      );
    } finally {
      server.close();
      server.closeAllConnections();
    }
  }),
);
