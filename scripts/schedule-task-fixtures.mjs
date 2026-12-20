import { readFileSync } from 'node:fs';
import { decisionLibrary } from '@rez-claims/contracts';
import { testFiles } from './submission-fixtures.mjs';
export const library = decisionLibrary(
  readFileSync(new URL('../docs/GUIDED_ASSISTANCE.md', import.meta.url), 'utf8'),
);
export const file = (name) => Buffer.from(testFiles.find((f) => f.name === name).text);
export const policy = {
  organization: 'SYN-ORG',
  group: 'SYN-GROUP',
  revision: 1,
  professional: true,
  outpatient: true,
  scheduleVersion: 'SYN-ROUTE-1',
  sourceSha256: 'd'.repeat(64),
  mappings: [
    { setting: 'PROFESSIONAL', location: '11', revenue: null, entry: 'P1' },
    { setting: 'PROFESSIONAL', location: '11', revenue: null, entry: 'P2' },
    { setting: 'OUTPATIENT', location: '13', revenue: '0450', entry: 'O1' },
  ],
};
export const schedule = {
  version: policy.scheduleVersion,
  sourceSha256: policy.sourceSha256,
  sourceDocRef: 'SYN-TEST',
  status: 'SIGNED',
  signedBy: 'SYN-TEST',
  effectiveFrom: '2026-01-01',
  effectiveThrough: '2026-12-31',
  entries: ['99213', '71046', '99283'].map((code, i) => ({
    id: policy.mappings[i].entry,
    setting: policy.mappings[i].setting,
    codeSystem: 'HC',
    codeStart: code,
    codeEnd: code,
    modifiers: [],
    basis: 'PER_UNIT',
    rateCents: 1000,
    percentBps: null,
  })),
};
