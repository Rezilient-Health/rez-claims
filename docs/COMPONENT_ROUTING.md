# Employer and service routing

[Enrollment diagram](workflows/enrollment.md) · [Provider checks](workflows/provider.md) · [WakeMed acceptance](WAKEMED_ACCEPTANCE.md)

## Who acts

| Owner | Evidence and next action |
| --- | --- |
| Integration | Register the group ID, display name, issuer and roster. For each location and health system pin the plan, network, contract, schedule and funding assignment. Configure the payer and connector independently of the patient. Correct a missing or inconsistent assignment before rechecking. |
| Operations | Verify the archived test receipt, digest, claim position, subscriber, payer and control. Preserve the original if the record is disputed. |
| Benefits | Check the individual, subscriber relationship, coverage dates, engagement at the assigned site and provider participation. Request dated evidence for missing, overlapping, stale or conflicting records. A parent's enrollment cannot establish newborn coverage. |
| Claims Review | Request upstream correction for a confirmed excluded service or an unexpected non-engaged submission. Hold the whole claim when any component fails. A matching sibling proceeds independently to contract comparison. |
| Finance | Verify terms and the authorized payee separately. A match cannot reserve funds, switch a bank, approve payment or release an 835. |

## Test worker boundary

The internal `inspectComponents` comparison accepts an explicitly enabled assignment for a single archived test claim. The host supplies the assignment, scoped employer history, versioned service policy, participation roster and evidence reader. No browser or model supplies these records. The same read-only result is available to manual and assisted callers. It records references to the source revisions, the claim and the archive. No external delivery or durable disposition occurs. Existing Operations release controls remain unchanged.

The synthetic profile requires an exact service, site, form, revenue code and provider match. A line-level rendering identity supersedes the claim renderer. Institutional claims also require the attending provider. Unsupported inpatient configurations and date spans remain held. Rejecting an intake, denying reimbursement and requesting a correction are separate decisions. A proposed correction never changes the submitted payer.

## Evidence required before activation

- Data and Benefits must confirm how source organization, plan, TPA, group, member and dependent codes map to the registered population. The isolated reader projects only needed fields from an explicitly supplied test pool. The test profile uses inclusive midnight boundaries. Missing, partial-day and ambiguous timestamps require review pending approved source semantics.
- A current eligibility row or an unclaimed MPI candidate cannot establish historical coverage alone. Require complete dated history, separate engagement evidence and versioned links. Repeat a retroactive comparison with new evidence and retain the original decision. Do not change prior payments.
- Patient identity ownership and MPI authority remain open. Keep MPI disconnected. Claims patient ID, subscriber ID, eligibility reference and claim ID remain separate.
- The caller must persist and audit any subsequent human decision and verify current versions again. This comparison has no production registration. Enablement requires workflow review, source agreement, role approval and an approved release path.

## Verification and rollback

Run `node --test scripts/component-review.test.mjs` after building. The isolated database integration suite checks filtering and rollback using synthetic eligibility rows. To roll back, remove the test worker entry and reader and restore the prior workflow references. No database migration, connector activation or production data change is involved.
