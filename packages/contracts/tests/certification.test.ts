import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certificationFollowUp, template, certificationStream, type CertificationLog, ediKey, certificationPreparation, defaults, EdiProfile, wakeMedDraft } from '@rez-claims/contracts';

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
