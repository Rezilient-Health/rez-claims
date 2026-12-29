# Local readiness review · December 27, 2026

[Platform readiness and acceptance evidence](PLATFORM_READINESS.md)

[Draft exchange requirements and sample coverage](EDI_EXCHANGE_DRAFT.md) describe which decisions need FinThrive, WakeMed, plan administrator and Finance confirmation.

## Candidate verification

Rebuild the review packet with `node scripts/release-review.mjs` in a clean checkout of the proposed commit. Confirm each referenced change is present, check the exact commit in CI and resolve the gates below with dated evidence. A link to an open review is insufficient.

The December 24 isolated pilot exercised 14 baselines under each settlement order, interrupted replies, grouped remittances, rejected facility responses and returns. Restore preserved one simulated settlement and one pending 835 through restart. Rollback to worker `685b483` and redeployment preserved the exchange. The extra-file test stopped recovery. Repeat the exercise on the proposed release and obtain independent bank, partner and posting evidence before a live restart.

See the [employee release checklist](EMPLOYEE_ACCESS.md) for offline registration, callback and rollback verification. Keep live employee sign-in disabled pending separate tenant and release approval.

Signed local employee tests covered revoked and expired sessions, same-role workspace changes, independent Finance approval and persistent sign-out. Security still needs to confirm identity registration, grants, external-user exclusion and cutover evidence. Keep live Okta last.

## December 27 · Readiness checks

See [Lane 8 verification](SCOPE_LANES.md#lane-8-verification) for the latest isolated tests. The [incident runbook](OPERATIONS.md#pilot-incident-and-rollback--rp-1755) now covers recovery of Finance export receipts. The separately built prior worker used main `0145aa3d`. Repeat recovery against the actual release and production recovery objectives before any cutover.

## December 26 · Lane 8 rehearsal

| Item | Local evidence | Outstanding decision |
| --- | --- | --- |
| 8.1–8.2 | Two employer queues, twelve competing actions, concurrent acknowledgment, transfer, withdrawal during a delayed read, revocation and closure passed. | Operations must approve owner and backup assignments, deadlines and calendars. |
| 8.3–8.4 | An incomplete failed job or replay history prevents verification of a signed closure. Repair restores the same closure. | Engineering must confirm retry rules and notification destinations. |
| 8.5 | Two fresh restore checks passed. A separately compiled worker from main 1f385a68 and the candidate retained 14 submissions, 12 mixed claims, one simulated $125 settlement and one 835. An extra file and an altered unpaid claim were each rejected. | Repeat [rollback](OPERATIONS.md#pilot-incident-and-rollback--rp-1755) on the selected builds. Agree on recovery targets and obtain independent reconciliation. |
| 8.6 | 210 claims, 165 priced, 240 competing actions, 180 stale responses, 15 remittances and zero dead jobs. The simulated ledger settled $1,875. Mixed-file access and conflicting receipts were checked separately. | Agree on representative volume and latency targets. This is a correctness drill. |
| 8.7 | Checked interrupted saves, keyboard and touch paths, role controls and layouts at 320, 768 and 1440 pixels. | Complete device acceptance and accessibility review. |
| 8.8 | All 24 Demo claims passed. Both manual and assisted paths covered returns and rejected responses in both settlement orders. Demo made no service monitor request. | Review presentation scenarios separately from operational acceptance. |
| 8.9 | Under each remittance timing, 14 baseline comparisons and 11 fault cases passed. Grouped claims reconciled separately. | Keep every gate below open until dated evidence is verified for the exact release. |

## Launch decision · RP-1755 · December 24, 2026

**Hold deployment.** Every gate below is open. Review the [77 scope items](SCOPE_LANES.md), [original acceptance packages](PHASES.md) and [15 risks](RISK_REGISTER.md) against the exact candidate commit. The coordinators are proposed internal roles. They retain written external replies without granting partner access.

| Gate | Proposed coordinator | Evidence still required |
| --- | --- | --- |
| Covered services and pricing · R06–R08, R15 | Benefits and Pricing | Signed HB/PB scope, effective fee schedules, exclusions, modifier and plan rules, eligibility and provider sources, identity ownership, independent line totals and edit responsibilities |
| Corrections and disputes · R08–R09 | Claims Review and Finance | Source correction route, replacement and void examples, deadlines, adjustment authority and separate recovery authorization |
| Exchange and posting · R10–R11 | Integrations | Approved guides, controls, test folders, enrollment, FinThrive sign-off per 837P, 837I and 835 direction, and independent Epic posting results for HB and PB. File acknowledgment alone cannot establish posting. |
| Money movement · R01–R05, R12 | Finance | Authorized provider and group matching, account change verification, employer funding, bank enrollment, grouping, dual approval, remittance timing, returns and independent ledger reconciliation |
| Support and reporting · R13–R14 | Operations | Named primary and backup contacts, service calendars, alert destinations, external response windows, report recipients, thresholds and acceptance of outstanding balances |
| Privacy and access | Security | Approved data boundary, retention and deletion tests, audit export access, AI permission and manual alternative, signed employee scope and revocation, tenant registration and rollback rehearsal |
| Release and recovery | Engineering | Passing candidate and resulting main checks, exact workflow revision approvals, device review, production-like restore and rollback with agreed recovery time and data loss targets |
| Go-live | Initiative owner | Dated business, partner, Finance, Security and release decisions tied to the reviewed commit, configuration and open exceptions. Obtain separate permission before any activation. |

Record the decision, owner, timestamp, evidence location, applicable environment, expiry and revision in the controlled release record. Reopen the affected gate when an input changes. Keep secrets and patient records out of repository evidence.

### Prepare a release review

From the root of a clean checkout with dependencies installed, run `node scripts/release-review.mjs`. To save the JSON locally, redirect it to an ignored file under `.local/`. Keep the original output with the controlled review record. Regenerate after merging because the commit changes.

The report lists the commit, eight gate decisions awaiting evidence, 15 risks and 24 acceptance packages with their 77 scope references. Each package includes the item title, ticket, baseline, reviewable outcome and review links. The offline check validates each PR label and destination against this repository and rejects duplicate links within an item. Use the optional GitHub check below to reconcile review links with the candidate. Baselines describe the scope at planning time. Use the dated test record to verify current behavior. Each gate lists its register IDs, including shared risks. If a gate or risk assignment changes, reconcile the register, checklist and release script together before generating another packet.

For a read-only CI snapshot, use an authenticated GitHub CLI and a full clone. Fetch main before running the check. The default command stays offline.

```sh
git fetch origin main
mkdir -p .local
node scripts/release-review.mjs --github > .local/release-evidence.json
```

Read `ci.openHeads` for all open PR numbers in the repository, including work outside the candidate. Each PR appears once. A pass requires a matching successful run and completed, successful job evidence at the exact head. Missing, cancelled or conflicting checks stay unverified. If a successful run conflicts with the job evidence, `headCheck.runResult` preserves the original run outcome and `headCheck.result` shows `unverified`. Check the linked run before relying on it. A pass does not establish a merge, acceptance or authority to deploy.

GitHub can show the same checks on several PRs that share a commit. Read `headCheck.association` alongside the result.

- **Direct** means the validation run identifies just that PR. Open reviews require this match. A newer linked run takes precedence even while its job is absent from the check list. A successful run still needs a completed, successful job.
- **Unique historical head** means GitHub returned an empty PR list on a closed or merged review and only that PR has the commit as its head in the collected history. This preserves historical evidence without asserting a direct link.
- **Checkout** applies to historical shared heads in the optional log review. The initial fetch must name the PR and the exact merge commit printed by Git. Confirm the recorded head and base in `headCheck.tested`. This evidence does not establish a successful main push.
- **Ambiguous** means the run cannot establish a result for that PR. Preserve the original outcome in `runResult` and obtain independent evidence before relying on it. A run explicitly linked to another PR is excluded.

### Check the base before merging a stack

Run `node scripts/release-review.mjs --checkouts` from the clean candidate when reviewing a stack. This adds `ci.openBases` to the GitHub snapshot. It reads the existing job log for each passing open head with a single matching job and PR association. It also checks historical jobs when multiple reviews share one head and the run has an empty PR list. It retains only the PR number, commit references and the job URL. No Actions run is started. Log access is optional. Use `--github` for the metadata-only report.

- **Exact** means the checkout recorded the same base and head commits. Check the actual diff and target branch before merging.
- **Same files** means the base commit changed but its Git tree matches. Review the changed history and any base-dependent checks. This remains in `needsReview`.
- **Base changed** means different files. Revalidate the new proposed merge. A different head, ambiguous job, missing association, unavailable log or unknown Git tree also needs review. Fetch missing history before repeating a tree comparison.

The current base shown in PR metadata can differ from the checkout used at test time. The optional check identifies the runner's recorded merge parents. It cannot prove a merge was accepted or the current target branch was tested by name. Refresh if a PR changes. Recheck the actual main push separately.

### Review landed changes

Read `ci.candidateReviews` for the exact checkout, `ci.mainCheck` for current main and `ci.candidateMainCheck` for a push of this candidate on main. A branch can pass its PR check and still lack a main result. The collector expands a full PR window and reads all available validation pages. It stops on overlapping pages, a changed run count or a short result. Missing or expired results remain unverified. Regenerate if reviews change. The command stops if main moves during collection.

Use `ci.integrations` to review one result per first main landing across the collected reviews. Check the exact merge SHA and its main run. Stacked PRs may share one landing. Linked and unlinked PRs remain separate, and a later pass cannot erase an earlier failure.

Inspect `ci.unlinkedReviews` for PRs whose head or recorded merge is in the candidate history but which have no scope link. This includes stacked work and squash merges. Check each diff against the acceptance criteria before linking it. Some earlier changes may be administrative or superseded. A provisional merge on an open PR does not count. These records stay separate from `ci.reviews` and its `withGaps` count. The exact candidate may also appear in `candidateReviews`.

Check `ci.historyWindow` before interpreting an empty list. If either limit was reached, retrieve older evidence separately. A missing link, passing check or recorded integration cannot establish business acceptance.

For each linked PR, `landedAt` identifies the first main commit containing the recorded merge. `sourceArrived` traces the head separately, including branches merged through another PR. Inspect `gaps` for unmerged changes, missing ancestry and checks. A later green run points to a possible repair. Verify the fix against the failed step before resolving it. A commit in history can also have been reverted. Review the final behavior on the exact candidate. No CI result grants launch approval.

The report compares each diagram revision with its recorded decision. A missing or changed revision needs review. A matching record still requires independent confirmation of the decision and authority. Record the actual owner, environment, configuration revision, evidence location, timestamp and expiry in the controlled system. Verify hosted CI for both the PR head and the resulting main commit separately. The report cannot read external approvals, change a gate or enable deployment.

### Rehearsal and rollback

- Run `node scripts/pilot-evidence.mjs` against disposable local data. Both initiation and settlement passed 14 baseline comparisons each, 11 fault challenges each, rejected facility responses and independent grouped replies.
- Run `npm run test:restore` and `npm run test:handoff`. An interruption after two claims recovered the original receipts. The restored pilot verified 14 receipts, 11 jobs, one settlement and one resumed 835. A separate correction drill retained two reconciliations, one return and $125 net. A changed service history blocked recovery even with a matching dump checksum.
- For manifest 15 check **Employee sign-outs verified**. Require the sign-out records to match after restore and the test sessions to stay revoked through both worker starts. Keep admission closed until Security accounts for sign-outs after the snapshot and approves session recovery.
- For manifest 14 also verify **Worker recovery verified**. Compare failed job state, service clocks and transaction control counters before and after two starts. A rollback rehearsal using worker `685b483` on an isolated compatible schema retained one simulated $125 settlement and one 835. Repeat with the selected rollback build before release. Recovery targets remain open.
- For manifest 13 verify **Pilot records matched** in the sandbox recovery panel. The independent fingerprint covers the 14 submissions and 12 mixed-file claims, including unpaid work. Confirm the first restart publishes only the pending 835, with the expected claim revision and worker audit events. The second restart must preserve the first result exactly. Treat reassignment of a held claim as a discrepancy even if payment totals match. An older manifest cannot attest to this check.
- Repeat `npm run test:exchange -- --browser --restore` with and without `--return-first`. Loopback HTTP and SFTP recovered accepted and rejected 999s and rejected TA1s. Return-first cases retained the outstanding balance after acknowledgment. No external partner participated.
- Stop new intake and outbound work on scope leakage, missing evidence, duplicate delivery, stale approvals or unexplained totals. Preserve the original archive and audit log. Keep uncertain bank requests blocked pending trace lookup. Restore into isolation and compare each receipt, hold, job, remittance and ledger entry. Roll back only to a schema-compatible build. Reconcile externally observed effects before replay. Require independent Finance and release approval before resuming.

### Check controlled record references

Use a clean candidate checkout. Supply the expected environment and configuration revision independently of the evidence. The release reviewer can compare a partial list against all eight gates, ten Finance decisions and eight operational decisions offline.

```sh
node scripts/release-review.mjs --evidence pilot config-4 < /path/to/controlled-references.json
```

Provide a JSON array with one entry per supplied gate. Use the exact gate name from the packet. This fictional example illustrates the format.

```json
[{
  "name": "Exchange and posting · R10–R11",
  "commit": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "environment": "pilot",
  "configurationRevision": "config-4",
  "owner": "owner-ref",
  "evidenceLocation": "record-42",
  "decision": "pending",
  "recordedAt": "2026-12-21T00:00:00Z",
  "expiresAt": "2026-12-24T00:00:00Z"
}]
```

Use opaque references of up to 96 characters beginning with a letter or digit and containing only ASCII letters, digits, dots, underscores or hyphens. Keep the records outside Git. Use UTC times with seconds and optional three-digit milliseconds. Decisions are `pending`, `declined` or `approved`. Unknown gates, duplicate entries, extra fields and malformed rows stop the check.

The same input array accepts optional Finance records. For each, copy the exact `name` and add the 64-character `workflowRevision` from the corresponding `financeDecisions` entry on the reviewed candidate. All nine standard fields are still required. Never relabel an older decision with a new revision. Use the version actually reviewed. A changed workflow requires fresh review. General gate entries retain the nine-field format.

Check `evidenceReview.finance` for all ten items. A Money movement record leaves the individual items open. HB and PB require independent payee and Epic records. The other six decisions cover grouping, bank method, release authority, 835 timing, zero payment and returns. Consult [Finance and posting authority](DECISIONS.md#finance-and-posting-authority) for coordinators and holds. Record external confirmation internally. No partner account is needed.

Use `evidenceReview.followUp` to route each of the 26 decisions. Each entry names the proposed coordinating team, evidence required, current status and next action. For Finance and operational decisions, check the linked ticket and diagram review independently. A current partner record can still have a missing or changed diagram approval. Resolve declined decisions with their owners and obtain fresh evidence when the configuration or revision changes. Only a controlled record can identify the actual decision authority.

Review `evidenceReview.gates` for missing or stale records. An approved entry that matches the candidate, environment, configuration and time shows **verify source**. Independently check the decision, signer authority, exceptions and supporting material in the controlled system. Owner and record references stay out of the output. A successful command only means the report was generated. Deployment stays on hold.

### Check individual scope items

Use this review to distinguish a working implementation from local verification, sandbox verification, human acceptance, partner validation and production readiness. Each of the 77 items has six independent checks. Start with an empty array to list every expected record in `evidenceReview.items`.

```sh
printf '[]' | node scripts/release-review.mjs --items pilot config-4
node scripts/release-review.mjs --items pilot config-4 < /path/to/controlled-item-references.json
```

Use the current scope ID, ticket and acceptance package. Copy the full commit from the candidate. The example below shows how to record an outstanding partner decision.

```json
[{
  "item": "5.5",
  "ticket": "RP-1746",
  "package": "F1",
  "stage": "partner",
  "blocker": "partner",
  "commit": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "environment": "pilot",
  "configurationRevision": "config-4",
  "owner": "owner-ref",
  "evidenceLocation": "record-42",
  "decision": "pending",
  "recordedAt": "2026-12-21T00:00:00Z",
  "expiresAt": "2026-12-24T00:00:00Z"
}]
```

Supply at most one current record per item and stage. Use `implementation`, `local`, `sandbox`, `human`, `partner` or `production`. A pending or declined decision needs a blocker from `defect`, `policy`, `access`, `partner`, `evidence` or `approval`. An approved record requires a null blocker. Preserve prior versions, source evidence and follow-up details in the controlled record. Keep identifiers opaque and follow the same reference and date rules as the gate review.

Missing rows remain missing. Stale records show why they need replacement and cannot supply a current blocker. Reviewers must verify every reported approval against its source. A complete report still leaves deployment on hold. Check diagram revisions, release gates, Finance and Operations decisions separately.

## Non-Demo build

**Local integration testing is underway. Partner acceptance and production release are pending.** The Review queue and Operations use a database, API and worker. They run independently of the presentation walkthrough under Demo.

| Capability | Working locally | Required before partner use |
| --- | --- | --- |
| Claim intake | Generated 837P and 837I envelopes, archive and receipt inspection, duplicate holds and [isolated S3 exchange](S3_READINESS.md) | Implement full X12 mappings and responses against licensed guides. Confirm FinThrive test folders and controls. |
| Identity and pricing | Provisional patient IDs distinct from claim IDs, enrollment history, eligibility checks, versioned pricing and benefit simulations | Confirm identity ownership and enrollment keys, approve rates and compare independent totals. MPI remains unlinked. |
| Review | Team queues, role-owned escalations, evidence, audited reassessments and assisted suggestions using synthetic data | Confirm employee access and decision authority. Automatic finalization and live AI remain off. |
| Settlement | Human approval, simulated employer-funded provider payouts, ledger, returns and reconciliation | Agree on bank instructions, settlement evidence and 835 release timing. No real funds move. |
| Remittance | [Professional and facility test cases](REMITTANCE_REVIEW.md), JSON response simulations, retry and reply checks | Produce standards-compliant 835 files, confirm the partner can accept them and record the response. |
| Operations | Employer and carrier reports, alerts, recovery and mobile tests | Validate data scope and access, rehearse with the partner and complete pilot sign-off. |

For the manual 835 milestone, start with **Operations → Tests → Manual 835 review**. The $125 professional and $400 facility payments use fixed sample rates. These examples exercise the workflow and provide no evidence of approved WakeMed pricing or FinThrive acceptance.

## Package evidence

This review includes updated local evidence for signed synthetic sessions, audit history, payment separation, recovery and mobile workflows. Each row names the local evidence and what remains to close the [phase checklist](PHASES.md). See [verification history](STATUS.md) for measured results. All 24 work packages still require acceptance review.

| Package | Local evidence | Remaining work or decision |
| --- | --- | --- |
| A1 | Workspace build, Compose, CI workflow and browser scripts | Review deployment and CI evidence for latest commits |
| A2 | Queue tests cover leases and retry. The restore drill consumed a pending facility approval once after recovery (D5.6) | Review production schema and grants |
| B1 | packages/x12/src/index.ts and envelope tests | Validate implementation-guide versions and controls |
| B2 | [Archive routing checks](LOCAL_EVIDENCE.md#archived-837-route-checks), canonical contract and generated companion fields | Real 837P/I mappings and golden samples require licensed guides and approved examples |
| B3 | S3ExchangeAdapter, receipt tests and [isolated rehearsals](S3_READINESS.md) | Confirm partner folders, retention and immutable archive policy |
| B4 | DeliveryStore and delivery.postgres.test correlate simulated controls | Guide-backed TA1 and 999 generation and partner outcomes |
| B5 | intake.ts and the 14-case baseline distinguish exact and possible duplicates | Validate edits and 277CA against approved samples |
| C1 | ScheduleStore, stage-schedules.py and schedulePreview.ts | Private proposals staged. Confirm signed versions, effective dates, rate bases and rounding |
| C2 | Dated enrollment, patient histories and read-only routing comparisons across plans and funding accounts (C2.10, C2.20–25) | Confirm identity ownership, field mappings, group identifiers and future MPI authority |
| D1 | eligibility.ts, roster tests and [identity comparison](#identity-comparison) | Confirm authoritative identifiers and repeat against independently labeled partner examples |
| D2 | localPricing, schedulePreview and benefitLab | Confirm independent cent expectations, assignment of benefit responsibility and accumulator source |
| D3 | reviewGate and synthetic duplicate holds | The local hold console covers 13 reasons. Approved adjustments, denial evidence and reasons remain external |
| D4 | [Signed schedule comparison](../scripts/schedule-parity.mjs) after disabled, unavailable, declined and interrupted guidance. Offline fee schedule comparison against the same service ranges, settings and modifiers as local pricing ([D4 checks](../packages/domain/tests/advice.test.ts)). Synthetic investigation drafts, reviewer confirmation, preservation of manual notes and unresolved follow-up (E2.35) | Codex CLI examples use fixed fictional issues. Live model use requires separate approval |
| D5 | The unique APPROVE event records the result. D5.6 verified consumption after restore, replay protection and batch rollback on a one-cent discrepancy | Review finalization and balancing rules. Keep automatic finalization disabled |
| E1 | [Signed employee drills](INTEGRATIONS.md) test role changes, revocation, mobile expiry, cache isolation and attribution | [Line proposals](OPERATIONS_WORKSPACE.md#propose-a-line-change) pause approval. Confirm override rules, denial list and employee directory policy |
| E2 | operations-browser and employee-browser exercise role-owned escalation, expiry and mobile recovery | [Coverage comparison](EMPLOYER_SCENARIOS.md#review-queue-coverage-comparison) uses recorded service dates. Confirm live group authority |
| F1 | balance.ts and synthetic document lifecycle | Guide-backed 835 with independently verified controls, denial and zero-pay cases |
| F2 | Six loopback HTTP/SFTP drills cover archived 999 acceptance, 999 rejection and TA1 rejection. Pilot evidence separates Operations confirmation from Finance settlement (H2.39) | Confirm release trigger, destination and partner acknowledgments |
| F3 | [Scenario inventory](LOCAL_EVIDENCE.md) and sample staging | [Synthetic review packet](REMITTANCE_REVIEW.md) covers both cases. Real 835 needs approved samples and pricing |
| G1 | [Funding simulation](EMPLOYER_SCENARIOS.md#funding-simulation) compares payees and account balances. The [employee audit drill](CONNECTOR_MAP.md#signed-payment-separation) checks separate employees and batch rollback. The [payment rehearsal](PAYMENT_REHEARSAL.md) uses a local bank or an optional Stripe test adapter | Stripe test account verification remains open. Finance approves grouping, trace and release policy |
| G2 | LocalClaims events and contention.mjs | Independent posting expectations and authorized reversal policy |
| G3 | SettlementReview, return handling and scoped site reports with period journal checks | Bank contract, reference format and finance reconciliation review |
| H1 | [14-case walkthrough](LOCAL_EVIDENCE.md#following-a-scenario-after-intake), scoped employer and carrier downloads, independent Demo | Verify partner scenarios separately from the 14 generated baseline cases |
| H2 | [Runbook](OPERATIONS.md), recovery.mjs and local-health.mjs | Confirm alert owners, employee pilot, security and launch sign-offs |

## Identity comparison

**RP-1735 · ID-04 · December 25**. Run `npm test -w @rez-claims/domain` for the [offline comparison](../packages/domain/tests/syntheticRouting.test.ts). The first three rows repeat the [original family and group exercise](EMPLOYER_SCENARIOS.md). Each row is a separate synthetic encounter. The expected person is scored only after lookup. No candidate is stored or merged.

| Scenario | Eligibility only | With individual ID | With individual ID and independent confirmation |
| --- | --- | --- | --- |
| Subscriber | Ambiguous | Correct | Correct |
| Dependent | Ambiguous | Correct | Correct |
| Same number in another group | Correct | Correct | Correct |
| Renewed eligibility ID | Correct | Correct | Correct |
| Missing individual ID, one active record | Correct | Missed | Missed |
| Family number only | Ambiguous | Missed | Missed |
| Dependent submitted with subscriber ID | Ambiguous | Wrong | Conflict |
| Independent confirmation disagrees with a correct match | Correct | Correct | Conflict |
| Unenrolled dependent | Wrong | Held | Held |

The eligibility comparison filters by group, issuer, eligibility number and service date. A single active subscriber can still be the wrong person for a dependent. The individual ID separates the two enrolled family members, but a misattributed ID can select the subscriber. Independent confirmation catches that conflict and can also block a correct link. A conflict needs manual review of both sources. A missed link means the person was enrolled but required evidence was absent. A held result correctly withheld a link for an unenrolled person.

The nine selected cases establish failure modes. They cannot estimate population accuracy. Obtain independently labeled subscriber, dependent and renewal examples and agree who can verify an identity conflict before enabling any automated linkage. MPI and identity ownership remain open.

## Pilot handoff

In Operations → Tests, expand **Pilot decisions** under Scenario evidence. The six reviews cover decisions 1–11 and launch gate H2.3. The JSON download includes the same list in `pilotReviews` even when the scenario list is filtered. Each entry names the reviewers or identifies an unassigned owner and lists the evidence to collect. Decision 11 appears in two reviews because payment grouping and employee authentication have different owners.

The checklist is a read-only snapshot of the decision register. Update `apps/web/src/PilotReviews.tsx` alongside changes to that register. A scenario passing, payment reconciling or recovery drill succeeding leaves the reviews pending.

Use the [decision register](DECISIONS.md) for ownership and the [14-case inventory](LOCAL_EVIDENCE.md#partner-scenario-inventory) for evidence by scenario. Collect references to approved test evidence in the controlled system. Keep claim files, private workbooks and credentials out of Git.

| Review | Evidence still required to proceed |
| --- | --- |
| Partner exchange | FinThrive identifiers, licensed guides, companion rules and approved test samples. Infrastructure must verify the actual inbound, archive and outbound locations, retention and pickup. The isolated S3 rehearsal used generated objects only. |
| Eligibility and pricing | Confirm identity ownership, individual and dependent matching, roster authority and service-date routing. Obtain approved schedules, plan responsibility and independent line totals before comparing the professional and facility cases. |
| Remittance and funds | Alex and Finance review the funding account, payee, trace, grouping, release trigger, returns and reconciliation evidence. Record WakeMed and FinThrive test feedback for both 835s, including the zero-pay decision. |
| Employee pilot | Confirm named operators, directory roles, security and retention controls. Exercise the [runbook](OPERATIONS.md) on approved devices with the assigned teams. Record unresolved defects and retest results. |
| Launch | Record WakeMed acceptance, Alex’s funding and reconciliation review and Sam’s go-live decision against H2.3. A successful synthetic run cannot close these gates. |

## Regression scope

Repeat the isolated scenario drill and the mobile Operations walkthrough after changes to approval, payment or delivery. Verify the two release settings separately. Check that a returned payment, disputed 835 or missing bank posting prevents a clean reconciliation result even when the original intake passed. The full Demo remains an independent presentation.

Local report checks include synthetic enrollment by service date, site totals, employer and carrier permissions, role changes during downloads, and offline expiry. Release evidence still requires verified external identities, production routing inputs, partner examples, human approvals and physical device testing.

## Operational release evidence · RP-1755

The current recommendation remains **HOLD**. The December 24 local drills recovered signed decisions and original 835 history, detected a missing reply and a missing Finance match, and verified one publication across a prior worker and a candidate. The 210-claim contention run exercised 240 competing actions. These are synthetic checks. Production recovery targets, capacity, partner testing and deployment authority remain open.

Review the eight `operationalDecisions` alongside the eight launch gates and ten Finance records. Use the same controlled input format as Finance, including the exact name and workflow revision. Inspect `evidenceReview.operations` by entry. A matching record still requires verification with its source. No decision in this report grants release.

- Integrations records separate written responses for FinThrive 837P inbound, 837I inbound and 835 outbound. Check all seven results for each current test plan and settings revision. A positive response for one direction leaves the others open. Finance still needs independent HB and PB Epic posting evidence.
- Operations confirms support coverage and service targets separately. Reporting and Privacy verify the authorized audience and controls.
- Engineering compares measured restoration with approved targets. Engineering and Operations separately confirm rollback authority, prior build and restart conditions.

A changed configuration, candidate or workflow invalidates the affected evidence. Keep external contacts, source documents and decision references outside Git.

## Employee access · RP-1744

| Step | Current evidence and remaining work |
| --- | --- |
| 9.1 Internal grants | Disposable signed employees only. Check assignment, organization, group and role on each request. Verify the original employer, grant, workspace, role and expiration again after the sign-out ledger responds. Logout binds to the authenticated session across directory refresh. Replaying the old session after restoring its directory entry still fails. |
| 9.2 Registration | Await tenant administrator confirmation of employee-only assignments, issuer, audience, exact callback and sign-out URLs by environment, credential provisioning path and rotation owner. Record references only. |
| 9.3 Login | Live login remains disabled. Before release test the approved callback, failed and cancelled sign-in, session renewal, expiration and sign-out on the assigned test tenant. An identity alone grants no application role. Never fall back to sandbox access. |
| 9.4 Authorization | Run `node scripts/managed-processing.mjs` and `node scripts/isolated-operations.mjs --employees-only` from the repository root after building. The latter runs the three employee browser drills on a disposable local server. Repeat against approved test identities before cutover. Verify unassigned, conflicting, expired, revoked, external and wrong-employer cases cannot read or act. |
| 9.5 Cutover | Rehearse directory outage, key rotation, session recovery and rollback with Security. Stop admission, revoke affected sessions, retain audit data and verify denials after restart before restoring access. Require separate approval for the reviewed revision. |

External trading partners have no employee login. Complete remaining independent work before any live identity integration.
