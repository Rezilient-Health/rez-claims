# WakeMed claims · Work items by scope lane

[Scenario inventory](SCENARIO_INVENTORY.md) · 1.2 local coverage includes synthetic comparisons and manual alternatives. Approval remains open.

December 22, 2026 · Acceptance gap review · [Current progress](STATUS.md)

[Scope boundaries](SCOPE_REVIEW.md) · [Risk register](RISK_REGISTER.md) · [Build order](BUILD_GOAL.md) · [Original acceptance criteria](PHASES.md)

The nine lanes set delivery order. Each row maps to the closest existing Jira subtask and original [acceptance package](PHASES.md). Related tickets provide coordination points. Additional criteria for coding corrections, disputes, Epic posting, service levels and certification are tracked in [Scope review](SCOPE_REVIEW.md) under RP-1801 through RP-1805. The item numbers are review references. They do not create Jira issues or replace the 24 original acceptance packages. The baseline includes local work through `b4cbfdd`. The review links point to implementation, rehearsal or planning evidence. For decision and deferred rows they describe prerequisites only. See [release gates](READINESS.md) for outstanding approvals. Ticket references indicate related work. The risks link to open decisions.

**Local** means a specific capability has synthetic or local evidence. **Extend** means part exists and the listed work remains. **Planned** identifies required work without a verified end-to-end result. **Decision** requires an owner or partner to confirm the rule. **Deferred** stays out of the current rollout. No status implies production acceptance.

## 1. Claim investigation and manual resolution

RP-1790, RP-1789, RP-1738–1739, RP-1742–1744, RP-1801 · Risks R06–R08, R13

| Item | Related ticket · package | Baseline | Reviewable outcome | Review links |
| --- | --- | --- | --- | --- |
| 1.1 Missing-rate review | RP-1790 · D2 | Local | Pricing sees the archived line and dated schedule. Matching, conflicting and absent amendments have separate outcomes. A signed finding retains the hold until recheck. | [#52](https://github.com/Rezilient-Health/rez-claims/pull/52), [#54](https://github.com/Rezilient-Health/rez-claims/pull/54) |
| 1.2 Scenario inventory | RP-1790 · D4 | Extend | For every supported 837, 835 and hold reason, record the responsible role, required sources, permitted actions, manual route, unresolved inputs and regression case. | [#53](https://github.com/Rezilient-Health/rez-claims/pull/53), [#111](https://github.com/Rezilient-Health/rez-claims/pull/111) |
| 1.3 Evidence retrieval | RP-1790 · D4 | Extend | Fetch only the authorized claim, affected lines, enrollment, dated references and relevant history. Reject stale versions and cross-employer access. | [#54](https://github.com/Rezilient-Health/rez-claims/pull/54), [#55](https://github.com/Rezilient-Health/rez-claims/pull/55), [#148](https://github.com/Rezilient-Health/rez-claims/pull/148), [#200](https://github.com/Rezilient-Health/rez-claims/pull/200) |
| 1.4 AI instructions and adapters | RP-1790 · D4 | Extend | Use one decision contract across providers. Validate citations, uncertainty, missing inputs and allowed next steps with fictional examples. Suppress repeat investigation without new evidence. | [#55](https://github.com/Rezilient-Health/rez-claims/pull/55), [#148](https://github.com/Rezilient-Health/rez-claims/pull/148), [#201](https://github.com/Rezilient-Health/rez-claims/pull/201) |
| 1.5 Manual parity | RP-1739 · D4 | Extend | With assistance off, unavailable, interrupted or declined, retain evidence and reach the same authorized outcome. Accepting guidance prepares a draft. A distinct confirmation saves it once. | [#52](https://github.com/Rezilient-Health/rez-claims/pull/52), [#56](https://github.com/Rezilient-Health/rez-claims/pull/56), [#138](https://github.com/Rezilient-Health/rez-claims/pull/138), [#148](https://github.com/Rezilient-Health/rez-claims/pull/148), [#149](https://github.com/Rezilient-Health/rez-claims/pull/149), [#202](https://github.com/Rezilient-Health/rez-claims/pull/202) |
| 1.6 Specialist handoff | RP-1742 · E1 | Extend | Claims, Benefits and Pricing can refer, transfer, request information, record findings and resume the failed check without restarting intake. | [#56](https://github.com/Rezilient-Health/rez-claims/pull/56), [#138](https://github.com/Rezilient-Health/rez-claims/pull/138), [#150](https://github.com/Rezilient-Health/rez-claims/pull/150), [#203](https://github.com/Rezilient-Health/rez-claims/pull/203) |
| 1.7 Revenue Integrity | RP-1801 · D3 | Extend | Distinguish source coding errors from internal pricing errors. Route source corrections externally and internal corrections to Pricing. Track response, aging and revalidation. | [#57](https://github.com/Rezilient-Health/rez-claims/pull/57), [#58](https://github.com/Rezilient-Health/rez-claims/pull/58), [#151](https://github.com/Rezilient-Health/rez-claims/pull/151) |
| 1.8 Role-specific review | RP-1743 · E2 | Extend | Show team queue, reason, evidence, previous decisions, next owner and one primary action. Preserve audit history through reopening and reassignment. | [#59](https://github.com/Rezilient-Health/rez-claims/pull/59), [#152](https://github.com/Rezilient-Health/rez-claims/pull/152) |
| 1.9 Coding ownership | RP-1801 · B5 | Decision | Agree which edits Epic, FinThrive and Rezilient perform and when to reject, hold or refer. Keep automatic denials disabled. | [#58](https://github.com/Rezilient-Health/rez-claims/pull/58) |

**Exit test** — Resolve the same case manually and with assistance. Compare outcomes and audit records. With missing evidence, identify the owner, waiting state and recheck trigger without creating a second referral.

## 2. Corrections, disputes and financial recovery

RP-1724, RP-1738, RP-1742, RP-1746, RP-1751–1752, RP-1802 · Risks R03, R08–R09, R12

| Item | Related ticket · package | Baseline | Reviewable outcome | Review links |
| --- | --- | --- | --- | --- |
| 2.1 Original claim linkage | RP-1724 · B2 | Extend | Link a replacement or void by payer control reference within the correct employer, group and claim form. Hold missing, conflicting, reused or ambiguous references. | [#60](https://github.com/Rezilient-Health/rez-claims/pull/60), [#153](https://github.com/Rezilient-Health/rez-claims/pull/153) |
| 2.2 Unpaid replacement comparison | RP-1736 · D2 | Local | Optional frequency 7 comparison preserves the unpaid original and presents corrected lines against signed rates without authorizing payment. | [#61](https://github.com/Rezilient-Health/rez-claims/pull/61), [#154](https://github.com/Rezilient-Health/rez-claims/pull/154) |
| 2.3 Corrected line disposition | RP-1736 · D2 | Extend | Compare added, removed and changed lines, recalculate amounts and preserve both versions. Require review before changing the disposition. | [#61](https://github.com/Rezilient-Health/rez-claims/pull/61), [#154](https://github.com/Rezilient-Health/rez-claims/pull/154) |
| 2.4 Prior financial exposure | RP-1752 · G3 | Extend | Route pending payments, settled payments, returns and existing remittances to Finance. Prevent a second payout while the first is unresolved. | [#62](https://github.com/Rezilient-Health/rez-claims/pull/62), [#155](https://github.com/Rezilient-Health/rez-claims/pull/155) |
| 2.5 Voids and reversals | RP-1751 · G2 | Extend | Build on the local frequency 8 offset and staged 835. Handle unremitted voids, failed offsets, repeated requests and previously reversed payments. | [#63](https://github.com/Rezilient-Health/rez-claims/pull/63), [#157](https://github.com/Rezilient-Health/rez-claims/pull/157) |
| 2.6 Dispute case | RP-1802 · E1 | Planned | Record reason, disputed amount, evidence, contract version, owner, response deadline and decision. Support no-change closure and escalation. | [#64](https://github.com/Rezilient-Health/rez-claims/pull/64) |
| 2.7 Underpayment and overpayment | RP-1802 · G3 | Planned | Compare expected, paid, remitted and posted amounts. Route an approved supplemental payment, recovery or correction through separate financial authorization. | [#65](https://github.com/Rezilient-Health/rez-claims/pull/65) |
| 2.8 Corrected remittance | RP-1746 · F1 | Extend | Link original, correction, reversal, replacement and subsequent 835. Test repeated and concurrent submissions without duplicate recovery. | [#66](https://github.com/Rezilient-Health/rez-claims/pull/66), [#103](https://github.com/Rezilient-Health/rez-claims/pull/103) |
| 2.9 Authority | RP-1802 · G3 | Decision | Confirm who can authorize adjustments, dispute outcomes, recoveries and applicable response deadlines. | [#66](https://github.com/Rezilient-Health/rez-claims/pull/66) |

**Exit test** — Replay a corrected multi-line claim before and after settlement. Preserve the original, route the difference to the correct team and prove no duplicate financial posting.

## 3. Version-controlled plans and fee schedules

RP-1730, RP-1736–1738, RP-1787–1788 · Risks R06–R07, R09

| Item | Related ticket · package | Baseline | Reviewable outcome | Review links |
| --- | --- | --- | --- | --- |
| 3.1 Schedule intake | RP-1730 · C1 | Extend | Validate source, version, signature, dates, duplicates, overlaps, precision, code ranges, settings and import errors. Keep proposed rates inactive. | [#67](https://github.com/Rezilient-Health/rez-claims/pull/67), [#159](https://github.com/Rezilient-Health/rez-claims/pull/159) |
| 3.2 Plan resolution | RP-1787 · C2 | Extend | Resolve employer, enrollment, plan and schedule as of the service date. Explain missing or competing versions. | [#68](https://github.com/Rezilient-Health/rez-claims/pull/68), [#160](https://github.com/Rezilient-Health/rez-claims/pull/160) |
| 3.3 Written clarification | RP-1738 · D3 | Extend | Claims or Benefits records the external source, reference, date and response. Support clarification, withdrawal and continued hold. | [#69](https://github.com/Rezilient-Health/rez-claims/pull/69), [#161](https://github.com/Rezilient-Health/rez-claims/pull/161) |
| 3.4 Rule authoring | RP-1787 · C1 | Extend | Link an existing rule, draft a missing provision or correct a reference. Distinguish a claim-specific reference from a reusable plan change. | [#70](https://github.com/Rezilient-Health/rez-claims/pull/70), [#71](https://github.com/Rezilient-Health/rez-claims/pull/71), [#162](https://github.com/Rezilient-Health/rez-claims/pull/162) |
| 3.5 Impact preview | RP-1788 · D2 | Extend | Check linked and unlinked claims. Show before and after amounts, missing inputs, exclusions and previously paid cases without writes. | [#72](https://github.com/Rezilient-Health/rez-claims/pull/72), [#163](https://github.com/Rezilient-Health/rez-claims/pull/163) |
| 3.6 Independent approval | RP-1788 · E1 | Extend | Bind a second authorized employee's decision to the exact revision and impact preview. Test rejection, change requests, self-approval, stale evidence and concurrent edits. | [#73](https://github.com/Rezilient-Health/rez-claims/pull/73), [#164](https://github.com/Rezilient-Health/rez-claims/pull/164) |
| 3.7 Activation and reassessment | RP-1788 · D5 | Extend | Recheck affected holds once per authorized revision. Preserve unrelated holds and route changed results for review. Do not silently reopen paid claims. | [#74](https://github.com/Rezilient-Health/rez-claims/pull/74), [#165](https://github.com/Rezilient-Health/rez-claims/pull/165) |
| 3.8 Historical correction | RP-1788 · D3 | Extend | Reconstruct the rule used on a claim. Apply retroactive amendments and rollback through new versions with traceable decisions. | [#75](https://github.com/Rezilient-Health/rez-claims/pull/75), [#166](https://github.com/Rezilient-Health/rez-claims/pull/166) |
| 3.9 Contract decisions | RP-1730 · C1 | Decision | Confirm approved schedules, publication authority, effective-date precedence, inpatient method, rounding, bundling, lesser-of and override rules. | [#76](https://github.com/Rezilient-Health/rez-claims/pull/76) |

**Exit test** — Follow one missing-rule case from written response through preview, independent approval and scoped recheck. Prove excluded claims and balances remain unchanged.

## 4. Eligibility, identity and adjudication

RP-1731–1740 · Risks R01–R03, R06–R08, R15

| Item | Related ticket · package | Baseline | Reviewable outcome | Review links |
| --- | --- | --- | --- | --- |
| 4.1 Patient registry | RP-1732 · C2 | Extend | Maintain separate patient and claim IDs, subscriber and dependent relationships, enrollment history and future MPI references. Prevent uncertain merges. | [#77](https://github.com/Rezilient-Health/rez-claims/pull/77), [#167](https://github.com/Rezilient-Health/rez-claims/pull/167) |
| 4.2 Mixed batches | RP-1733 · B2 | Extend | Route each claim independently by employer, group, plan, location and health system. Isolate invalid siblings. | [#78](https://github.com/Rezilient-Health/rez-claims/pull/78), [#168](https://github.com/Rezilient-Health/rez-claims/pull/168) |
| 4.3 Eligibility | RP-1735 · D1 | Extend | Check service-date coverage, roster freshness and approved pilot criteria. Handle missing, overlapping and expired enrollment. | [#79](https://github.com/Rezilient-Health/rez-claims/pull/79), [#169](https://github.com/Rezilient-Health/rez-claims/pull/169) |
| 4.4 Provider participation | RP-1731 · C2 | Extend | Distinguish billing, rendering and attending identities. Validate effective participation and capture corrected roster evidence. | [#80](https://github.com/Rezilient-Health/rez-claims/pull/80), [#119](https://github.com/Rezilient-Health/rez-claims/pull/119), [#170](https://github.com/Rezilient-Health/rez-claims/pull/170) |
| 4.5 Payee matching | RP-1735 · D1 | Extend | Use billing NPI and TIN to look up an effective authorized mapping. Hold missing, conflicting or expired matches. Keep bank instructions separate. | [#81](https://github.com/Rezilient-Health/rez-claims/pull/81), [#120](https://github.com/Rezilient-Health/rez-claims/pull/120), [#171](https://github.com/Rezilient-Health/rez-claims/pull/171) |
| 4.6 Professional and facility pricing | RP-1736 · D2 | Extend | Validate codes, place of service, revenue codes, modifiers, units and dates. Keep unapproved inpatient, drug, bundled and percentage methods disabled. | [#82](https://github.com/Rezilient-Health/rez-claims/pull/82), [#172](https://github.com/Rezilient-Health/rez-claims/pull/172) |
| 4.7 Duplicate prevention | RP-1727 · B5 | Extend | Distinguish file replay, reused control, exact duplicate, separate encounter and corrected submission. Preserve the reviewed pair and disposition. | [#83](https://github.com/Rezilient-Health/rez-claims/pull/83), [#173](https://github.com/Rezilient-Health/rez-claims/pull/173) |
| 4.8 Zero-pay resolution | RP-1738 · D3 | Extend | Separate valid zero, missing rate, incorrect mapping, missing rule and member responsibility. Route evidence, reprice and verify the final decision. | [#84](https://github.com/Rezilient-Health/rez-claims/pull/84), [#174](https://github.com/Rezilient-Health/rez-claims/pull/174) |
| 4.9 Benefit design | RP-1737 · D2 | Extend | In isolated tests cover copays, coinsurance, individual and family deductibles, HSA scenarios, late claims, reversals and rollover. Pilot activation requires approval. | [#85](https://github.com/Rezilient-Health/rez-claims/pull/85), [#175](https://github.com/Rezilient-Health/rez-claims/pull/175) |
| 4.10 Finalization | RP-1740 · D5 | Extend | Balance claim and service amounts in cents. Prevent unresolved holds, unapproved adjustments or unsupported denials from advancing. | [#86](https://github.com/Rezilient-Health/rez-claims/pull/86), [#176](https://github.com/Rezilient-Health/rez-claims/pull/176) |
| 4.11 Ownership and scope | RP-1731 · C2 | Decision | Confirm roster source, identity ownership, MPI authority, eligible populations, HB/PB services and patient liability. | [#87](https://github.com/Rezilient-Health/rez-claims/pull/87) |

**Exit test** — Process a mixed employer and dependent batch with clean, unsupported and ambiguous lines. Verify each financial result independently and keep unauthorized cases held.

## 5. Funding, bank payments, 835 and Epic reconciliation

RP-1746–1748, RP-1750–1752, RP-1754, RP-1803 · Risks R01–R05, R09, R11–R12

| Item | Related ticket · package | Baseline | Reviewable outcome | Review links |
| --- | --- | --- | --- | --- |
| 5.1 Funding and payees | RP-1750 · G1 | Extend | Display the WakeMed-funded account, Rezilient's administrative role and verified recipient independently. Require controlled payee enrollment and changes. | [#88](https://github.com/Rezilient-Health/rez-claims/pull/88), [#113](https://github.com/Rezilient-Health/rez-claims/pull/113), [#127](https://github.com/Rezilient-Health/rez-claims/pull/127), [#177](https://github.com/Rezilient-Health/rez-claims/pull/177) |
| 5.2 Payment runs | RP-1750 · G1 | Extend | Group by authorized payee, funding account and batch. Reserve available funds, hold shortages and enforce separate preparation and approval. | [#89](https://github.com/Rezilient-Health/rez-claims/pull/89), [#122](https://github.com/Rezilient-Health/rez-claims/pull/122), [#177](https://github.com/Rezilient-Health/rez-claims/pull/177) |
| 5.3 Bank connector | RP-1750 · G1 | Extend | Exercise sandbox authorization, submission, status lookup, timeout recovery and duplicate protection. Record bank references without real transfers. | [#90](https://github.com/Rezilient-Health/rez-claims/pull/90), [#178](https://github.com/Rezilient-Health/rez-claims/pull/178) |
| 5.4 Ledger and settlement | RP-1751 · G2 | Extend | Reconcile funding, reservation, initiation, settlement, return and reversal with append-only entries and unique posting references. | [#91](https://github.com/Rezilient-Health/rez-claims/pull/91), [#123](https://github.com/Rezilient-Health/rez-claims/pull/123) |
| 5.5 Remittance generation | RP-1746 · F1 | Extend | Balance professional and institutional 835s across claims, service lines, contractual adjustments, approved responsibility and payment trace. | [#92](https://github.com/Rezilient-Health/rez-claims/pull/92), [#111](https://github.com/Rezilient-Health/rez-claims/pull/111), [#179](https://github.com/Rezilient-Health/rez-claims/pull/179) |
| 5.6 Release and delivery | RP-1747 · F2 | Extend | Gate release on approved timing, publish to the test outbound route, distinguish pickup from acknowledgment and handle late, missing or rejected responses. | [#93](https://github.com/Rezilient-Health/rez-claims/pull/93), [#179](https://github.com/Rezilient-Health/rez-claims/pull/179) |
| 5.7 Epic crosswalk | RP-1803 · F3 | Planned | Map HB and PB claim references, line identifiers, remittance codes and payment traces to expected Epic posting outcomes. | [#94](https://github.com/Rezilient-Health/rez-claims/pull/94), [#124](https://github.com/Rezilient-Health/rez-claims/pull/124), [PR 180](https://github.com/Rezilient-Health/rez-claims/pull/180) |
| 5.8 Posting exceptions | RP-1803 · H1 | Planned | Validate full, partial, zero, unmatched and reversed payments. Capture actual Epic results or workqueue exceptions separately from file receipt. | [#94](https://github.com/Rezilient-Health/rez-claims/pull/94), [#115](https://github.com/Rezilient-Health/rez-claims/pull/115), [#125](https://github.com/Rezilient-Health/rez-claims/pull/125), [PR 180](https://github.com/Rezilient-Health/rez-claims/pull/180) |
| 5.9 Financial close | RP-1752 · G3 | Extend | Reconcile submitted charges, allowed amount, ledger, bank, 835 and posted balance. Send unexplained differences to lane 2. | [#95](https://github.com/Rezilient-Health/rez-claims/pull/95), [#101](https://github.com/Rezilient-Health/rez-claims/pull/101), [#115](https://github.com/Rezilient-Health/rez-claims/pull/115), [#116](https://github.com/Rezilient-Health/rez-claims/pull/116), [#125](https://github.com/Rezilient-Health/rez-claims/pull/125), [#135](https://github.com/Rezilient-Health/rez-claims/pull/135), [PR 180](https://github.com/Rezilient-Health/rez-claims/pull/180) |
| 5.10 Finance decisions | RP-1750 · G1 | Decision | Confirm authorized payees, HB/PB grouping, bank method, release authority, 835 timing, zero-pay handling and Epic sign-off. | [#109](https://github.com/Rezilient-Health/rez-claims/pull/109) |

**Exit test** — Trace a funded claim through a balanced test 835, a bank return and recovery. Keep partner posting acceptance open until WakeMed supplies evidence.

## 6. Employer onboarding and FinThrive exchange

RP-1723–1728, RP-1733, RP-1747–1748, RP-1754, RP-1805 · Risks R03, R10–R11, R15

| Item | Related ticket · package | Baseline | Reviewable outcome | Review links |
| --- | --- | --- | --- | --- |
| 6.1 Employer setup | RP-1733 · C2 | Extend | Configure groups, plans, sites, provider networks, effective dates, roster sources, fee assignments, funding and processing flags. | [#96](https://github.com/Rezilient-Health/rez-claims/pull/96), [PR 181](https://github.com/Rezilient-Health/rez-claims/pull/181) |
| 6.2 Partner profiles | RP-1723 · B1 | Extend | Version trading partner identifiers, companion guide settings, 837P/I and 835 templates and environment-specific routing. | [#97](https://github.com/Rezilient-Health/rez-claims/pull/97), [#128](https://github.com/Rezilient-Health/rez-claims/pull/128), [PR 182](https://github.com/Rezilient-Health/rez-claims/pull/182) |
| 6.3 Connector administration | RP-1728 · B3 | Extend | Configure S3, SFTP and API adapters, secret references, permissions, test connections, health, retries and environment separation. | [#97](https://github.com/Rezilient-Health/rez-claims/pull/97), [#130](https://github.com/Rezilient-Health/rez-claims/pull/130), [PR 183](https://github.com/Rezilient-Health/rez-claims/pull/183) |
| 6.4 File lifecycle | RP-1725 · B3 | Extend | Separate inbound, work, immutable archive, quarantine, error and outbound locations. Validate stable files, receipt history, integrity, recovery and safe replay. | [#98](https://github.com/Rezilient-Health/rez-claims/pull/98), [#131](https://github.com/Rezilient-Health/rez-claims/pull/131), [PR 184](https://github.com/Rezilient-Health/rez-claims/pull/184) |
| 6.5 Intake and acknowledgments | RP-1726 · B4 | Extend | Parse envelopes and multiple claims. Confirm TA1, 999 and 277CA responsibility, rejection behavior, deadlines and control-number handling. | [#98](https://github.com/Rezilient-Health/rez-claims/pull/98), [#132](https://github.com/Rezilient-Health/rez-claims/pull/132), [PR 185](https://github.com/Rezilient-Health/rez-claims/pull/185) |
| 6.6 EDI inspection | RP-1724 · B2 | Extend | Keep original segments, translated fields, validation results and claim-line navigation available from intake, evidence and Settings. | [7836309](https://github.com/Rezilient-Health/rez-claims/commit/7836309), [#98](https://github.com/Rezilient-Health/rez-claims/pull/98), [#132](https://github.com/Rezilient-Health/rez-claims/pull/132), [PR 186](https://github.com/Rezilient-Health/rez-claims/pull/186) |
| 6.7 Certification preparation | RP-1805 · H1 | Planned | Obtain enrollment, contact names, guides, representative test pairs, agreed dates, environments and test criteria. Begin this coordination early. | [#99](https://github.com/Rezilient-Health/rez-claims/pull/99), [#128](https://github.com/Rezilient-Health/rez-claims/pull/128), [#133](https://github.com/Rezilient-Health/rez-claims/pull/133), [PR 187](https://github.com/Rezilient-Health/rez-claims/pull/187) |
| 6.8 Certification execution | RP-1805 · F3 | Decision | Obtain written inbound and outbound results for acceptance, rejection, missing files, duplicates, corrections, pickup and replay. Keep Epic posting proof separate. | [#99](https://github.com/Rezilient-Health/rez-claims/pull/99), [#133](https://github.com/Rezilient-Health/rez-claims/pull/133) |

**Exit test** — Demonstrate an isolated round trip for both forms with recoverable errors. Confirm partner acceptance independently. External users remain file-exchange participants only.

## 7. Reporting and audit

RP-1721, RP-1743, RP-1752, RP-1756 · Risks R09, R13–R15

| Item | Related ticket · package | Baseline | Reviewable outcome | Review links |
| --- | --- | --- | --- | --- |
| 7.1 Operations | RP-1743 · E2 | Extend | Report claim stage, exception reason, responsible team, time waiting, aging and overdue work. | [#100](https://github.com/Rezilient-Health/rez-claims/pull/100), [#134](https://github.com/Rezilient-Health/rez-claims/pull/134), [PR 188](https://github.com/Rezilient-Health/rez-claims/pull/188) |
| 7.2 Financial reporting | RP-1752 · G3 | Extend | Show billed, allowed, adjusted, paid, returned, posted and outstanding amounts. Separate payment accuracy from unresolved timing differences. | [#101](https://github.com/Rezilient-Health/rez-claims/pull/101), [#135](https://github.com/Rezilient-Health/rez-claims/pull/135), [PR 189](https://github.com/Rezilient-Health/rez-claims/pull/189) |
| 7.3 Employer reporting | RP-1756 · H2 | Extend | Provide utilization, funding and savings by approved group and period. State the savings benchmark and exclusions. | [#102](https://github.com/Rezilient-Health/rez-claims/pull/102), [#136](https://github.com/Rezilient-Health/rez-claims/pull/136), [#137](https://github.com/Rezilient-Health/rez-claims/pull/137), [#190](https://github.com/Rezilient-Health/rez-claims/pull/190) |
| 7.4 Carrier and stop-loss | RP-1756 · H2 | Extend | Restrict detailed reporting by recipient, employer and purpose. Test patient-level access and Yuzu visibility boundaries. | [#102](https://github.com/Rezilient-Health/rez-claims/pull/102), [#137](https://github.com/Rezilient-Health/rez-claims/pull/137), [#190](https://github.com/Rezilient-Health/rez-claims/pull/190) |
| 7.5 Claim audit | RP-1721 · A2 | Extend | Trace receipt, evidence versions, employee confirmation, recommendations, decline, edits, escalation, disposition, reopening and financial recovery. | [#103](https://github.com/Rezilient-Health/rez-claims/pull/103), [#116](https://github.com/Rezilient-Health/rez-claims/pull/116), [#117](https://github.com/Rezilient-Health/rez-claims/pull/117), [#138](https://github.com/Rezilient-Health/rez-claims/pull/138), [#139](https://github.com/Rezilient-Health/rez-claims/pull/139), [#191](https://github.com/Rezilient-Health/rez-claims/pull/191) |
| 7.6 Audit export | RP-1721 · A2 | Extend | Export reconstructable events with actor, role, time, reason and result. Exclude unnecessary sensitive fields and verify access restrictions. | [#103](https://github.com/Rezilient-Health/rez-claims/pull/103), [#116](https://github.com/Rezilient-Health/rez-claims/pull/116), [#117](https://github.com/Rezilient-Health/rez-claims/pull/117), [#139](https://github.com/Rezilient-Health/rez-claims/pull/139), [#191](https://github.com/Rezilient-Health/rez-claims/pull/191) |
| 7.7 Reporting agreement | RP-1756 · H2 | Decision | Confirm recipients, definitions, cadence, delivery channel, retention and approval of detailed data. | [#109](https://github.com/Rezilient-Health/rez-claims/pull/109), [#140](https://github.com/Rezilient-Health/rez-claims/pull/140) |

**Exit test** — Reconcile totals to independent claim and ledger records and reconstruct a corrected claim from its export without exposing another employer's data.

## 8. Operational readiness and service levels

RP-1720–1721, RP-1743, RP-1754–1757, RP-1804 · Risks R08–R15

| Item | Related ticket · package | Baseline | Reviewable outcome | Review links |
| --- | --- | --- | --- | --- |
| 8.1 Ownership | RP-1804 · E2 | Planned | Assign primary and backup roles for each queue, failed file, payment discrepancy and external follow-up. | [#104](https://github.com/Rezilient-Health/rez-claims/pull/104), [#140](https://github.com/Rezilient-Health/rez-claims/pull/140), [#192](https://github.com/Rezilient-Health/rez-claims/pull/192) |
| 8.2 Service clocks | RP-1804 · E2 | Extend | Configure deadlines, business calendars, waiting states, clock suspension, restart, reminders and overdue escalation. Verify transfer behavior. | [#104](https://github.com/Rezilient-Health/rez-claims/pull/104), [#134](https://github.com/Rezilient-Health/rez-claims/pull/134), [#140](https://github.com/Rezilient-Health/rez-claims/pull/140), [#192](https://github.com/Rezilient-Health/rez-claims/pull/192) |
| 8.3 Worker reliability | RP-1721 · A2 | Extend | Test duplicate jobs, retries, dead letters, stuck work, backlog recovery and safe deployment restart. | [#105](https://github.com/Rezilient-Health/rez-claims/pull/105), [#141](https://github.com/Rezilient-Health/rez-claims/pull/141), [#142](https://github.com/Rezilient-Health/rez-claims/pull/142), [#193](https://github.com/Rezilient-Health/rez-claims/pull/193) |
| 8.4 Monitoring | RP-1755 · H2 | Extend | Alert the responsible team on missing feeds, response delays, failed jobs, funding shortages and reconciliation variances. Track acknowledgment and closure. | [#105](https://github.com/Rezilient-Health/rez-claims/pull/105), [#140](https://github.com/Rezilient-Health/rez-claims/pull/140), [#141](https://github.com/Rezilient-Health/rez-claims/pull/141), [#193](https://github.com/Rezilient-Health/rez-claims/pull/193) |
| 8.5 Disaster recovery | RP-1755 · H2 | Extend | Test backup restoration, integrity checks, controlled replay, deployment rollback and incident runbooks. | [#106](https://github.com/Rezilient-Health/rez-claims/pull/106), [#113](https://github.com/Rezilient-Health/rez-claims/pull/113), [#117](https://github.com/Rezilient-Health/rez-claims/pull/117), [#131](https://github.com/Rezilient-Health/rez-claims/pull/131), [#142](https://github.com/Rezilient-Health/rez-claims/pull/142), [#146](https://github.com/Rezilient-Health/rez-claims/pull/146), [#194](https://github.com/Rezilient-Health/rez-claims/pull/194) |
| 8.6 Performance and isolation | RP-1720 · A1 | Extend | Exercise concurrent reviewers, mixed files, slow responses, revoked sessions and employer boundaries under load. | [#107](https://github.com/Rezilient-Health/rez-claims/pull/107), [#114](https://github.com/Rezilient-Health/rez-claims/pull/114), [#143](https://github.com/Rezilient-Health/rez-claims/pull/143), [#195](https://github.com/Rezilient-Health/rez-claims/pull/195) |
| 8.7 UI and accessibility | RP-1743 · E2 | Extend | Inspect desktop, tablet and phone widths, keyboard and touch, dialogs, evidence panels and interrupted workflows. Keep the next action visible. | [#107](https://github.com/Rezilient-Health/rez-claims/pull/107), [#144](https://github.com/Rezilient-Health/rez-claims/pull/144), [#148](https://github.com/Rezilient-Health/rez-claims/pull/148), [#196](https://github.com/Rezilient-Health/rez-claims/pull/196) |
| 8.8 Demo and regression | RP-1757 · H1 | Extend | Keep Demo independent. Mirror changed workflows and test intake through settlement, return and recovery with assistance both on and off. | [#108](https://github.com/Rezilient-Health/rez-claims/pull/108), [#129](https://github.com/Rezilient-Health/rez-claims/pull/129), [#145](https://github.com/Rezilient-Health/rez-claims/pull/145), [#197](https://github.com/Rezilient-Health/rez-claims/pull/197) |
| 8.9 Launch evidence | RP-1755 · H2 | Decision | Collect business approvals, partner acceptance, support contacts, service targets, privacy controls, recovery proof and rollback criteria. | [#109](https://github.com/Rezilient-Health/rez-claims/pull/109), [#114](https://github.com/Rezilient-Health/rez-claims/pull/114), [#118](https://github.com/Rezilient-Health/rez-claims/pull/118), [#121](https://github.com/Rezilient-Health/rez-claims/pull/121), [#126](https://github.com/Rezilient-Health/rez-claims/pull/126), [#129](https://github.com/Rezilient-Health/rez-claims/pull/129), [#146](https://github.com/Rezilient-Health/rez-claims/pull/146), [#198](https://github.com/Rezilient-Health/rez-claims/pull/198) |

**Exit test** — Run an end-to-end pilot rehearsal, interrupt it, restore service and reconcile all claims and payments. Record every unverified launch gate.

## 9. Live Okta integration

RP-1744 · Final implementation only · Dependent on authorized tenant setup

| Item | Related ticket · package | Baseline | Reviewable outcome | Review links |
| --- | --- | --- | --- | --- |
| 9.1 Internal access foundation | RP-1744 · E1 | Local | Test employee identity, internal role grants, employer scope, revocation and persistent sign-out independently of Okta. | [#110](https://github.com/Rezilient-Health/rez-claims/pull/110), [#147](https://github.com/Rezilient-Health/rez-claims/pull/147), [#199](https://github.com/Rezilient-Health/rez-claims/pull/199) |
| 9.2 Registration | RP-1744 · E1 | Deferred | Obtain approved application registration, issuer, redirect locations, assignment scope and secure credential provisioning from the authorized tenant team. | [#110](https://github.com/Rezilient-Health/rez-claims/pull/110) |
| 9.3 Employee login | RP-1744 · E1 | Deferred | Connect sign-in, callback, session issuance, expiration and logout. Retain internal application permissions. | [#110](https://github.com/Rezilient-Health/rez-claims/pull/110) |
| 9.4 Authorization tests | RP-1744 · E1 | Deferred | Deny unassigned employees, conflicting roles, revoked grants, cross-employer access and external partner identities. | [#110](https://github.com/Rezilient-Health/rez-claims/pull/110) |
| 9.5 Cutover | RP-1744 · H2 | Deferred | Verify session recovery, audit, rollback and production sign-off before activation. | [#110](https://github.com/Rezilient-Health/rez-claims/pull/110) |

**Exit test** — Verify approved employees can reach only their assigned workspace and revoked or external identities cannot regain access. Leave activation pending separate approval.

## Requirements across all lanes

Apply the [eight engineering rules](../agent-ref.md#claims-workflow-and-delivery-requirements). Keep manual and assisted permissions aligned. Every changed workflow needs a diagram, revision-specific approval, a named role, explicit employee confirmation where applicable, an audit trail and desktop and mobile tests. Keep unapproved processing disabled. Preserve independent Demo history. Verify PR and main CI separately. Track external commitments apart from local completion.

## Remaining checks across lanes

| Lane | Verify before acceptance |
| --- | --- |
| 1 | Keep investigation optional. Verify a cited comparison and its manual fallback for each new source. Resolve coding ownership with the initiative lead. |
| 2 | Confirm dispute deadlines and recovery authority. Staged corrections still require delivery and posting evidence. |
| 3 | Collect signed effective terms, approved rule sources and independent line expectations before activating shared changes. |
| 4 | Validate roster freshness, identity ownership and provider matching on authorized samples. Confirm covered service types, settings and cost sharing. |
| 5 | Verify persistent payee enrollment, controlled changes and revocation across funding decisions. Check dispute routing on a posted variance. Independent test comparisons do not establish bank authority. |
| 6 | Verify the assigned partner environment, directions, evidence retention and written certification separately. |
| 7 | Confirm benchmark, audience and privacy decisions. Reconstruct a claim across all affected audit sources and verify least-privilege exports. |
| 8 | Recheck merged CI, exact diagram revisions, recovery targets, approved devices and named support contacts against the release candidate. |
| 9 | Keep live implementation last. Obtain tenant configuration and separate cutover approval. Repeat authorization and rollback tests before launch. |
