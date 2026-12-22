import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certificationPreparation, defaults, EdiProfile, wakeMedDraft } from '@rez-claims/contracts';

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
