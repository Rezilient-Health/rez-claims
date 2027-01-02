# Employee pilot and recovery

The pilot can expand without a fixed participant list. Each added person still needs verified coverage on every service date. Keep pilot enrollment separate from staff permissions. Use synthetic fixtures only.

## Eligibility decision before connecting a source

Benefits and Data own the mapping from a platform user to an employee or dependent and the effective coverage record. Confirm the issuer, group, plan, source, relationship codes, active status, start and end boundaries, retroactive changes, roster freshness and engagement rule. Check a dependent sharing a subscriber ID, overlapping employers, a coverage gap between services and a retroactive correction. Preserve the original result and recheck the affected dates after an authorized correction.

The MPI affiliation lookup uses current eligible rows by user. This can help identify a person. It cannot prove retrospective coverage, select a payer or authorize a payment. Keep MPI disabled. The [isolated reader](../packages/db/src/eligibilityReader.ts) requires a verified binding and separate read-only pool. Never use the application migration connection against the eligibility source. Require an eligibility-only grant, verified schema and approved mapping before connection. Missing or conflicting evidence stays with Benefits. Incorrect payer configuration goes to Integration. See [enrollment](workflows/enrollment.md).

## Worksheet evidence

Use the [worksheet checklist](WAKEMED_ACCEPTANCE.md) to capture each step, actor, revision, expected amount and actual result. The counts below describe source rows and generated inputs separately. A passing scenario does not certify each source row.

| Worksheet | Source rows | Generated inputs | Owner and unresolved proof |
| --- | ---: | ---: | --- |
| SCN-01 | 55 | 1 | Benefits checks engagement and verifies expected absence upstream. |
| SCN-02 | 183 | 3 | Finance confirms admission pricing and excluded professional routing. |
| SCN-03A | 85 | 2 | Claims Review checks office and procedure charges independently. |
| SCN-03B | 49 | 2 | Finance verifies linked technical and professional allowances. |
| SCN-04 | 75 | 4 | Finance confirms dated drug, supply and exclusion terms. |
| SCN-05 | 79 | 4 | Benefits verifies newborn coverage. Finance confirms extra days, stop-loss and separate recipients. |
| SCN-06 | 79 | 3 | Claims Review confirms emergency level and external routing. |
| SCN-07 | 100 | 4 | Finance proves admission bundling and excludes duplicate ED payment. |
| SCN-08 | 10 | 2 | UAT lead supplies steps and selects the authorized pricing basis. Both alternatives stay disabled. |
| WP-01 | Separate case | 2 files, 4 claims | Integration obtains response rules for confirmed wrong-payer cases. Preserve the valid sibling. |

Run `node --test scripts/wakemed-acceptance.test.mjs scripts/guided.test.mjs` after building. The checks derive tasks from each parsed input, compare enabled and disabled decision paths, and inject missing evidence, stale state and insufficient permissions. Comparison uses fixed offline responses. No provider receives data. For persisted outcomes run `node scripts/review-parity.mjs` against the isolated lab. Compare the five holds across manual, accepted, declined and interrupted paths. Confirm one referral, note and signed return per claim and no payment or 835.

## Operations training and release checks

| Scope | Exercise | Pass condition |
| --- | --- | --- |
| 8.1, 8.4 | [Service alerts](workflows/service-clock.md) and `node scripts/service-monitor-browser.mjs` | Primary acknowledges, backup takes over only after transfer, closure needs recovered evidence. Revocation stops actions. |
| 8.3, 8.6 | `node scripts/concurrent-workers.mjs`, `node scripts/delivery-backlog.mjs` and `npm run test:load -- 3` | Fresh intake proceeds despite leases. Restart delivers 52 pending documents once and preserves 104 existing files. Local sample processed 42 claims with no dead letters. Establish production capacity separately. |
| 8.5, H2 | [Incident procedure](OPERATIONS.md#pilot-incident-and-rollback--rp-1755), `npm run test:restore`, `npm run test:handoff` | Preserve manifest compatibility. After migration compare every public table around worker polls. Allow the single expected 835 publication and routine heartbeat updates. Reject an extra sign-out even if money and files match. |
| 8.7, 8.8 | `node scripts/demo-parity.mjs` and the [Finance rehearsal](PAYMENT_REHEARSAL.md) | Keep Demo isolated. On phone, tablet and desktop, record a rejected transfer, verify automatic balance refresh, retry a failed refresh inline and confirm approval remains manual. Never repeat an uncertain payment. |
| 8.9, BEN-05 | Primary and backup practice an interruption and handoff. Record run, revision, owners, clock, resolution and signed review. | Operations approves staffing, escalation channel, training and restore targets. Benefits signs off coverage. Finance verifies exposure. Integration collects partner results. |

A separate build of main at `534186d9` and the candidate retained one local $125 settlement and one 835 across rollback and redeployment. Repeat with the intended release pair before cutover. See [exchange](PHASE_08.md), [posting](PHASE_09.md) and [reporting](PHASE_10.md). Independent HB and PB posting, FinThrive certification, workflow revision approvals, deployed identity and launch authorization are open. No live release.
