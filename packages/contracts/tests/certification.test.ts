import assert from 'node:assert/strict';
import { test } from 'node:test';
import { previewIntake, intakeCases, Certification, certificationCases, verifyEntry, certificationFollowUp, template, certificationStream, type CertificationLog, ediKey, certificationPreparation, defaults, EdiProfile, wakeMedDraft } from '@rez-claims/contracts';

const settings = { ...defaults, environment: 'test-preview' as const };
const profile = EdiProfile.parse({
  ...wakeMedDraft(),
  partnerQualifier: 'ZZ', partnerIsa: 'SYN-EXT', partnerGs: 'SYN-FROM',
  rezQualifier: 'ZZ', rezIsa: 'SYN-INT', rezGs: 'SYN-TO',
  payerId: 'SYN-PAYER', routeAlias: defaults.partner,
  ta1: 'On error', syntax: 'Required', claim: 'Required', deadline: '60',
  ta1Issuer: 'Trading partner', syntaxIssuer: 'Rezilient', claimIssuer: 'Rezilient',
  duplicate: 'Manual review', reused: 'TA1 rejection',
});

test('preparation compares saved routes independently per enabled test direction', () => {
  for (const form of ['837I', '837P'] as const) {
    assert.deepEqual(certificationPreparation(profile, form, settings), {
      route: settings.connections.inbound.path, reply: settings.connections.outbound.path,
      gaps: [], liveAllowed: false,
    });
  }
  const remit = certificationPreparation(profile, '835', settings);
  assert.equal(remit.route, settings.connections.remit.path);
  assert.equal(remit.reply, settings.connections.response.path);
  assert.deepEqual(remit.gaps, [
    ['Responses', ['835 acknowledgment']],
    ['Delivery', ['Match the saved 835 release timing', '835 grouping']],
  ]);
  const complete = certificationPreparation({
    ...profile, release: 'Initiation', batching: 'By payee', remitReply: 'Not requested', deadline: '',
  }, '835', settings);
  assert.deepEqual(complete.gaps, []);
  assert.equal(complete.reply, null);
  assert.equal(complete.liveAllowed, false);
});

test('configuration gaps flag conflicting instructions without granting access', () => {
  const check = certificationPreparation({
    ...profile, payerId: '', routeAlias: 'SYN-OTHER', transport: 'HTTPS', ta1: 'Not requested',
  }, '837I', defaults);
  assert.deepEqual(check.gaps.map(([section]) => section),
    ['Identifiers', 'Responses', 'Delivery', 'Environment & defaults']);
  assert.match(JSON.stringify(check.gaps), /conflicting TA1/);
  assert.throws(() => certificationPreparation({ ...profile, environment: 'Production' }, '835', settings));
  assert.throws(() => certificationPreparation({ ...profile, institutional: false }, '837I', settings));
});

test('inbound response responsibilities stay open on old drafts and isolate partner replies', () => {
  const legacy = { ...profile, ta1Issuer: undefined, syntaxIssuer: undefined, claimIssuer: undefined };
  for (const form of ['837P', '837I'] as const) {
    const check = (p: typeof profile) => certificationPreparation(p, form, settings);
    assert.deepEqual(check(legacy).gaps, [['Responses', ['TA1 issuer', '999 issuer', '277CA issuer']]]);
    const separate = { ...profile, deadline: '', ta1Minutes: '15', syntaxMinutes: '90' };
    assert.deepEqual(check(separate).gaps, [['Responses', ['277CA response window']]]);
    const external = check({ ...separate, syntaxIssuer: 'Trading partner', claim: 'Not requested' });
    assert.equal(external.reply, null);
    assert.deepEqual(external.gaps, []);
    assert.equal(external.liveAllowed, false);
    assert.equal(check({ ...profile, ta1: 'Not requested', reused: 'Manual review' }).gaps.length, 0);
  }
  for (const change of [{ ta1Minutes: '0' }, { claimMinutes: '99999' }, { syntaxIssuer: 'Unknown' }])
    assert.equal(EdiProfile.safeParse({ ...profile, ...change }).success, false);
});

test('certification summaries isolate revisions and prioritize failed cases over missing results', () => {
  const at = '2026-01-02T00:00:00Z';
  const draft = { profile, version: 1, at, author: 'admin' as const };
  const scope = {
    key: ediKey(profile), version: 1, confirmed: true, format: '837I',
    settingsRevision: 2, date: '2026-01-02',
  } as const;
  const plan = {
    ...scope, action: 'prepare', base: 0, enrollment: 'SYN-E', contact: 'SYN-C',
    owner: 'SYN-O', guide: 'SYN-G', pair: 'SYN-P', criteria: 'SYN-T',
  } as const;
  const history: CertificationLog = [{ actor: 'admin', at, entry: plan }];
  const stream = () => certificationStream(history, draft, '837I', 2);
  const failure = { ...scope, action: 'test', scenario: 'Replay', result: 'Fail',
    base: 1, reference: 'SYN-F' } as const;
  history.push({ actor: 'admin', at, entry: failure });
  assert.equal(stream().nextCase, 'Replay');
  assert.equal(stream().state.evidence.get('Replay')?.reference, 'SYN-F');
  assert.equal(certificationStream(history, draft, '835', 2).state.evidence.size, 0);
  assert.equal(certificationStream(history, draft, '837I', 3).state.evidence.size, 0);
  assert.equal(stream().summary, '1 to retest');
  assert.equal(stream().plan?.pair, 'SYN-P');
  assert.equal(certificationStream(history, draft, '837I', 3).plan, undefined);
  assert.equal(certificationStream(history, draft, '837P', 2).plan, undefined);
  assert.match(certificationFollowUp(stream(), plan.date), /Retest Replay/);
  assert.match(certificationFollowUp(stream(), '2026-01-01'), /Wait for the agreed test date/);
  assert.equal(certificationStream(history, draft, '837P', 2).summary, 'Plan needed');
  assert.equal(certificationStream(history, { ...draft, version: 2 }, '837I', 2).log.length, 0);
  assert.equal(certificationStream(history, draft, '837I', 3).summary, 'New plan needed');
  history.push({ actor: 'admin', at, entry: { ...failure, base: 2, reference: 'SYN-R', result: 'Pass' } });
  assert.equal(stream().nextCase, 'Acceptance');
  assert.match(certificationFollowUp(stream(), plan.date), /Collect evidence for Acceptance/);
  assert.equal(stream().state.passed, 1);
  assert.equal(stream().state.evidence.get('Replay')?.reference, 'SYN-R');
  history.push({ actor: 'admin', at, entry: { ...plan, base: 3 } });
  assert.equal(stream().state.passed, 0);
  assert.equal(stream().state.evidence.size, 0);
  assert.equal(stream().log.length, 4);
  const passed = { ...failure, base: 4, result: 'Pass' as const, reference: 'SYN-REUSED' };
  history.push({ actor: 'admin', at, entry: passed });
  const other = { ...passed, format: '835' as const, version: 2 };
  history.push({ actor: 'admin', at, entry: { ...other, key: 'other' } });
  assert.equal(stream().state.passed, 1);
  history.push({ actor: 'admin', at, entry: other });
  assert.equal(stream().conflict, true);
  assert.equal(stream().state.passed, 0);
  assert.equal(stream().log.length, 5);
  assert.match(certificationFollowUp(stream(), plan.date), /independent evidence/);
  history.push({ actor: 'admin', at, entry: { ...plan, base: 5 } });
  assert.equal(stream().conflict, false);
  assert.equal(stream().references.has('SYN-REUSED'), true);
  // Legacy source reuse in another direction cannot substantiate a pass.
  history.push({ actor: 'admin', at, entry: { ...passed, base: 6, reference: 'SYN-PROOF' } });
  history.push({ actor: 'admin', at, entry: { ...plan, format: '835', pair: 'SYN-PROOF' } });
  assert.equal(stream().conflict, true);
  assert.equal(stream().state.passed, 0);
  assert.equal(certificationStream(history, draft, '835', 2).conflict, true);
  history.push({ actor: 'admin', at, entry: { ...plan, base: 7 } });
  assert.equal(stream().conflict, false);
  assert.equal(stream().state.passed, 0);
});

test('confirm a different reply transport only for the active response route', () => {
  const connections = settings.connections;
  const split = { ...settings, connections: { ...connections,
    outbound: template('outbound', 'SFTP'),
    response: template('response', 'HTTPS'),
  }};
  for (const format of ['837P','837I'] as const) {
    const check = certificationPreparation(profile, format, split);
    assert.deepEqual(check.gaps, [['Delivery', ['Confirm separate reply transport · SFTP for replies to S3 files']]]);
    const partner = { ...profile, syntaxIssuer: 'Trading partner' as const, claimIssuer: 'Trading partner' as const };
    assert.deepEqual(certificationPreparation(partner, format, split).gaps, []);
  }
  const remit = { ...profile, release: 'Initiation' as const, batching: 'By payee' as const };
  assert.deepEqual(certificationPreparation({ ...remit, remitReply: 'Required' }, '835', split).gaps,
    [['Delivery', ['Confirm separate reply transport · HTTPS for replies to S3 files']]]);
  assert.deepEqual(certificationPreparation({ ...remit, remitReply: 'Not requested' }, '835', split).gaps, []);
});

test('passing corrections require separate source, corrected record and result IDs', () => {
  for (const format of ['837P', '837I', '835'] as const) {
    const test = {
      key: ediKey(profile), version: 1, settingsRevision: 0, format, confirmed: true,
      date: '2026-01-02', action: 'test', scenario: 'Correction', base: 1,
      result: 'Pass', reference: 'SYN-RESULT',
    };
    const pair = { original: 'SYN-FIRST', corrected: 'SYN-SECOND' };
    for (const patch of [{}, { original: pair.original }, { corrected: pair.corrected },
      { ...pair, corrected: pair.original }, { ...pair, original: test.reference },
      { ...pair, corrected: test.reference }, { ...pair, original: 'not a test ID' },
      { ...pair, scenario: 'Pickup' }])
      assert.equal(Certification.safeParse({ ...test, ...patch }).success, false);
    assert.ok(Certification.safeParse({ ...test, ...pair }).success);
    assert.ok(Certification.safeParse({ ...test, result: 'Fail' }).success);
  }
});

test('legacy correction results remain readable but cannot authorize a fresh acceptance', () => {
  const at = '2026-01-02T00:00:00Z';
  const draft = { profile, version: 1, at, author: 'admin' as const };
  const scope = { key: ediKey(profile), version: 1, format: '837P', confirmed: true,
    date: '2026-01-02', settingsRevision: 2 } as const;
  const entries: Certification[] = [{ ...scope, action: 'prepare', base: 0, enrollment: 'SYN-E',
    contact: 'SYN-C', owner: 'SYN-O', guide: 'SYN-G', pair: 'SYN-P', criteria: 'SYN-T' }];
  for (const scenario of certificationCases)
    entries.push({ ...scope, action: 'test', scenario, base: entries.length, result: 'Pass',
      reference: 'SYN-' + entries.length });
  const reply = { ...scope, action: 'response', base: entries.length, result: 'Accepted',
    reference: 'SYN-WRITTEN' } as const;
  verifyEntry(draft, entries, reply, scope.date, 'history');
  assert.throws(() => verifyEntry(draft, entries, reply, scope.date), /INVALID_EVIDENCE/);
  entries.push(reply);
  const current = () => certificationStream(entries.map(entry => ({ entry, actor: 'admin', at })),
    draft, '837P', 2);
  assert.equal(current().state.passed, 6);
  assert.equal(current().nextCase, 'Correction');
  assert.equal(current().state.response, '');
  assert.equal(current().log.at(-1)?.entry.action, 'response');
  const retest = { ...scope, base: entries.length, action: 'test', scenario: 'Correction',
    reference: 'SYN-NEW', original: 'SYN-A', corrected: 'SYN-B', result: 'Pass' } as const;
  verifyEntry(draft, entries, retest, scope.date);
  entries.push(retest);
  assert.equal(current().state.complete, true);
  assert.equal(current().state.response, '');
  verifyEntry(draft, entries, { ...reply, base: entries.length, reference: 'SYN-FINAL' }, scope.date);
});

test('response preview stops at the failed level and keeps partner windows separate', () => {
  for (const professional of [true, false]) {
    const draft = { ...profile, professional, institutional: !professional, ta1Minutes: '15' };
    const rows = (scenario: keyof typeof intakeCases, elapsed = 60) =>
      previewIntake(draft, scenario, elapsed).responses.map(r => [r.label, r.issuer, r.rejected, r.status, r.remaining]);
    const rejection = [['TA1', 'Trading partner', true, 'Overdue', -45]];
    assert.deepEqual(rows('interchange'), rejection);
    assert.deepEqual(rows('reused'), rejection);
    assert.deepEqual(rows('duplicate'), []);
    assert.deepEqual(rows('syntax'), [['999', 'Rezilient', true, 'Due now', 0]]);
    assert.deepEqual(rows('claim', 59), [
      ['999', 'Rezilient', false, 'Within window', 1],
      ['277CA', 'Rezilient', true, 'Within window', 1],
    ]);
    assert.deepEqual(rows('accepted').map(row => row[2]), [false, false]);
    assert.deepEqual(previewIntake({ ...draft, ta1: 'Not requested' }, 'reused', 0).responses, []);
    assert.deepEqual(previewIntake({ ...draft, environment: 'Production' }, 'accepted', 0).responses, []);
    for (const patch of [{ deadline: '' }, { syntaxIssuer: 'Confirm' as const }, { syntax: 'Confirm' as const }]) {
      const result = previewIntake({ ...draft, ...patch }, 'syntax', 100);
      assert.equal(result.responses[0]?.remaining, null);
      assert.equal(result.responses[0]?.status, 'Confirm response terms');
    }
    assert.throws(() => rows('accepted', -1));
  }
});
