# Fee schedule processing controls

RP-1724 and RP-1790 · Test worker only · [Routing diagram](workflows/schedule-gates.md)

## Default behavior

All comparison and assistance flags default to off. The worker host supplies a versioned [ProcessingPolicy](../packages/contracts/src/processingPolicy.ts) for the authenticated organization and employer group. Never accept these settings from a claim, browser, model or file drop. The supplied subscriber group is checked against the host configuration. It cannot establish eligibility or organization ownership.

| Control | What it permits in the test worker | Additional checks |
| --- | --- | --- |
| professional | Compare original professional lines | Exact location, HC code, modifier sequence, entry and whole units |
| outpatient | Compare original 13x institutional lines | Exact facility, revenue code, procedure, entry and whole units |
| assistance | Offer a comparison for an unresolved rate | Pricing role, current evidence, individual preference and an unused authorized amendment |

The worker requires a signed version, matching source digest, inclusive service dates, explicit setting mappings and one exact per-unit entry for every line. A missing, competing, zero or excessive allowance leaves the entire claim held. One claim's comparison is independent of its siblings. Rate ranges, fractional quantities, visits, cases, drug conversion, inpatient grouping and percentage rules need separate validated methods. No automatic pricing fallback is configured. The drug-detail check looks for product segments and selected drug revenue codes. It is not a comprehensive drug classifier.

The existing private workbook preview stays browser-only. Opening a proposal cannot turn on processing. Under Operations → Reference data → Proposed fee schedules, choose a section to filter the source rows. Flags count rows with one or more source warnings. A clean row still needs approved terms, dates, units and mapping. No private proposal was promoted.

## Evidence and decisions

1. The explicit worker entry point `reviewTest837` verifies the archived receipt and registers the trusted synthetic control. Duplicate and conflicting receipts stop before task creation. Existing pollers and Demo continue to use their own workflows.
2. The store evaluates the service lines against the pinned database schedule. It saves immutable tasks by receipt and claim ordinal. Replaying unchanged inputs reuses the task. A changed schedule or policy creates a fresh evidence revision on reevaluation.
3. The worker host supplies a verified employee context for an explicit confirmation, dispute or request. The store rechecks current evidence, ownership and fingerprint. A confirmation can acknowledge a comparison only. Every outcome leaves payment disabled. A dispute or request records internal work and does not contact an external party.
4. Pricing can compare a newly authorized amendment for a missing or ambiguous rate. The helper uses the existing manual question and evidence requirements. It does not perform inference or grant an adapter document access.
5. A correction or void needs one verified original in the same organization, group and form. Prior payment or remittance exposure requires Finance review. Payment amount, trace, settlement, 835 discrepancies and acknowledgment are separate checks. These decision helpers run against supplied test history and comparison results. Connecting live history, posting reversals and sending corrected remittances remain open.

## Verify

Run `npm run check`, then `npm run replay:837`. The task report separates the disabled default from an explicit fictional comparison profile. Run `node scripts/schedule-tasks.postgres.mjs` and `node scripts/schedule-scope-browser.mjs` with the local sandbox database available. The database drill uses an isolated database and a fictional signature.

Before wider use, add governed policy storage, bind it to the authenticated workspace and current signed schedule, connect employee actions to the persisted task queue, and verify all downstream effects against partner data. Configuration and employee identity in these tests are trusted worker inputs. No production toggle or external send is enabled.
