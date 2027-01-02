# Reporting access and evidence

```mermaid
flowchart TD
A[Internal employee selects a report and period] --> B{Role group and purpose permitted?}
B -->|No| C[Deny view and export]
B -->|Yes| D{Which evidence set?}
D -->|High-dollar notifications| RULE{Finance confirmed a group rule?}
RULE -->|No| NONE[No new notices]
RULE -->|Yes| LIMIT{Verified basis meets the enabled threshold?}
LIMIT -->|No| NONE
LIMIT -->|Yes| INBOX[Store one internal notice per group, claim and rule revision]
INBOX -->|Write failed| RETRY[Refresh to retry. Keep payment unchanged]
INBOX -->|Recorded| ROLE[Show history only to the selected internal role]
D -->|Daily claims| FILTER[Apply permitted employer, service, provider, status, form and date filters]
FILTER --> SHARED{Any selected claim has a disputed payment or shared bank reference across runs?}
SHARED -->|Yes| STOP
SHARED -->|No| FORMAT[Prepare daily CSV or PDF. Verify report against selection]
FORMAT --> AUDIT{Export receipt recorded and session still valid?}
AUDIT -->|No| C
AUDIT -->|Yes| FILE[Allow internal download. External delivery stays disabled]
D -->|Queue| E[Count claims by team, stage and exception reason]
E --> O1[Keep the review deadline with the assigned team during separate evidence checks]
O1 --> O2{Initial review event present?}
O2 -->|No| O3[Flag missing timing and label the run start estimate]
O3 --> O5
O2 -->|Yes| ORDER{Receipt at or before the first review event?}
ORDER -->|No| DISPUTED[Preserve the alert separately. Withhold unverified review and team waits]
DISPUTED --> O5
ORDER -->|Yes| REOPEN{First escalation or valid prior return before reopening?}
REOPEN -->|No| O5
REOPEN -->|Yes| O{Escalation and handoffs in order since review began?}
O -->|Yes| O4[Show verified team wait. Keep the original review deadline]
O -->|No| O5[Show unknown team wait and flag incomplete timing]
D -->|Approval timing| T1{Every approved claim has a receipt and subsequent or simultaneous approval?}
T1 -->|Yes| T2[Show mean time to approval]
T1 -->|No| T3[Withhold the affected mean in the report and daily CSV]
D -->|Payment transactions| TX{Finance or Operations admin access?}
TX -->|No| C
TX -->|Yes| TXOWNER{Reservation has a recorded organization?}
TXOWNER -->|Yes| TXSNAP[Use the original allocation and payment connection]
TXOWNER -->|No| TXUNKNOWN[Show unverified separately. Never substitute current enrollment]
TXSNAP --> TXRANGE[Filter organization, payment stage and UTC processing dates]
TXUNKNOWN --> TXRANGE
TXRANGE --> TXMATCH{Ledger balances and selected postings agree?}
TXMATCH -->|No| STOP
TXMATCH -->|Yes| TXNET[Count settlement less returns. Keep reservations and initiation separate]
TXNET --> TXDOWNLOAD[Recheck permissions and matching rows before internal CSV download]
D -->|Finance| F[Count blocked claims once and show concurrent bank and 835 issues separately]
F --> AMOUNTS{Payment evidence complete and each approval within billed charges?}
AMOUNTS -->|No| PAUSE[Withhold totals and daily export until verified]
AMOUNTS -->|Yes| STAGE[Group each approved claim once. Compare net settlement, unsettled amounts and returns]
STAGE --> TRACE[Open the payment record and verify all reported exceptions]
TRACE --> G[Require independent posting evidence]
G --> VALID{Finance scope, bank, 835 and service totals consistent with the reported status?}
VALID -->|No| STOP[Withhold inconsistent report and close action. Recheck the source]
VALID -->|Yes| G1{All service lines linked?}
G1 -->|No| G2[Withhold overall differences. Separate pending claims and compare only complete claims]
G1 -->|Yes| G3[Show shortfalls and excesses separately for payments and adjustments]
D -->|Registered payments| U[Verify unique claims, dated lines and full ledger before grouping by plan, site and first service period]
D -->|Audience preview| H[Hide prior detail while verifying recipient, group, period and site]
H --> SCOPE{Internal role, recipient, purpose and employer match a preview grant?}
SCOPE -->|No| C
SCOPE -->|Yes| H1{Group sources have valid dates, lines, unique posting evidence and consistent encounter ownership?}
H1 -->|No| C
H1 -->|Yes| H2[Apply site and period filters. Include returns through the cutoff]
H2 --> I{Recipient purpose}
I -->|Employer| J[Aggregate utilization and plan funding. Withhold incomplete savings]
I -->|Carrier| K[Verify each authorized claim amount and payment date against source records]
I -->|Stop loss| L[Authorized person totals only]
J --> J1[Separate unpaid plan liability from returned payments. Exclude member cost share]
J1 --> VERSION
V --> P{Unique dated reference for every assigned service?}
P -->|Yes| Q[Compare synthetic benchmark with approved amount by plan]
P -->|No| R[Withhold savings. Show missing or conflicting references and site gaps]
R --> M
U --> V[Exclude unresolved assignments from employer totals. Keep all lines of each selected claim]
Q --> W{All plans for this employer use one complete reference revision within safe totals?}
W -->|No| R
W -->|Yes| X[Show employer reference less approved amount. Returns affect funding only]
X --> COMPARE{Comparing runs for a selected employer?}
COMPARE -->|No| M
COMPARE -->|Yes| SAME{Distinct runs with the same period and complete matching reference revisions?}
SAME -->|No| GAP[Withhold savings change. Show the evidence gap]
SAME -->|Yes| DELTA[Compare savings alongside utilization and funding]
GAP --> M
DELTA --> M{Session and scope still valid?}
K --> OWNER{Each claim matches its selected person, encounter and service?}
L --> PERSON{Each person matches selected claim counts, liability and net?}
OWNER -->|No| C
PERSON -->|No| C
OWNER -->|Yes| VERSION{Preview bytes and recipient agreement both match?}
PERSON -->|Yes| VERSION
VERSION -->|No| C
VERSION -->|Yes| M
M -->|No| C
M -->|Yes| SNAP{Do both submitted references match the current scope and preview on the server?}
SNAP -->|No| REFRESH[Withhold file and refresh evidence for employee review]
SNAP -->|Yes| T{Ledger, site counts, agreement and CSV match the verified preview?}
T -->|No| C
T -->|Yes| AUDIT
FILE --> N[Review aggregate results or the authorized recipient CSV]
N --> A1[Compare exact fields, scope revision and worked totals for this recipient]
A1 --> A2[Document outstanding scope, cadence, secure delivery and retention decisions]
A2 --> A3[Require separate written approval for each revision. External delivery stays disabled]
```

Internal synthetic review only. No Yuzu delivery, partner access, payment authority or production export. The employee role and selected audience determine sample scope. The stop-loss view covers only SYN-A for Finance and administration. Confirm the actual recipient, agreement, purpose, minimum fields, delivery channel, retention, access audit and plan terms before enabling a production route. Returns reduce net paid without changing the reference savings calculation.

Under **Claims report**, choose the employer by name and group ID. The group ID distinguishes employers with identical names. Unresolved enrollment stays outside named group results. Finance sees employer, service and provider filters for approved claims only. Filter by receipt or approval day in UTC, or by first service date. A matching service includes the whole claim once. Current totals include replays. Registered payments and Audience preview have their own scopes.

Use **Download daily PDF** for a summary in dollars or **Download daily CSV** for cents and additional timing fields. In Audit history search for `report_export` to check the role, employee when authenticated, time, purpose, intended recipient, scope and exact file hash. A preparation event can precede an interrupted download. It cannot establish receipt or authorize external distribution.

In **Operations → Reports → Queue aging**, filter by **Exception reason** to count each matching claim once. Clear the reason to restore the full stage. Open **Timing evidence** to compare UTC timestamps. The review threshold follows the first review event. A transfer changes only the team wait. Use **Incomplete timing only** with the team, stage and overdue filters to isolate missing or disputed records. Keep overdue alerts based on estimates or conflicting dates separate from confirmed overdue counts. Review the claim audit before acting. These filters do not modify ownership or pause a service clock.

Use **Operations → Reports → Payment follow-up** to review approved claims in the selected date range and source. The billed amount in a stage includes only those approved claims. The wider payment position includes known charges on other submissions. Billed less approved describes the difference in this workflow. Confirm contractual adjustments against independent service evidence.

Approved equals net settled plus outstanding. Outstanding includes unsettled and returned amounts exactly once. A settled payment awaiting an 835 can have zero outstanding bank balance and still require reconciliation. Select **Review payment** to inspect the underlying payment. A returned payment needs Finance review before any further action. Confirm Epic posting separately.

### Compare an employer across runs

In **Registered group payments**, choose an employer and service period, then select a comparison run. Compare people, claims and service lines alongside approvals, settlements, returns and outstanding balances. The period uses the first service date and includes later payment events. Claims without a unique employer and plan stay outside employer totals.

For both runs, subtract approved charges from the complete sample reference. The change is selected savings less baseline savings. A change in utilization can change total savings even at the same rates. Returns change funding only. Inspect the plan benchmarks in each run if either side lacks coverage. A missing comparison stays unavailable. No benchmark values enter the CSV.

### Check recipient detail

Use **Operations → Reports → Audience preview** to inspect the sample recipient, purpose, group and fields. Employer downloads contain grouped totals. A carrier preview includes claim and encounter identifiers. Stop-loss detail is limited to one row per person with claim count, plan liability and net paid. The service checks those rows against the selected claims and postings before returning any detail. The browser checks the response version for unexpected changes, verifies the session and compares the CSV with the preview.

A mismatch blocks that preview and its download. Recheck scope and source assignments before retrying. Yuzu has no report grant. No external delivery or production access is enabled. The version check detects inconsistent bytes and grants no access.

### Review a reporting agreement

Under **Operations → Reports → Audience preview**, open **Reporting agreement**. Compare liability and net paid against the sample ledger. Expand **Sample fields and revision** to see the CSV columns and two SHA-256 references. Changing the selection closes the prior review.

- **Review scope** identifies the definition revision, recipient, purpose, employer, site, period, basis, fields, row grouping, units and calculation terms. Obtain a new decision when it changes.
- **Verified preview** identifies the selected data. Reconcile the totals again if the rows change within the same scope.

The CSV request sends both preview references. After checking employee access, the server recomputes both references and withholds the file if either differs or is absent. Review the refreshed evidence before retrying. The browser checks both references again on download. A missing or mismatched reference blocks the affected result even if the CSV bytes match. An unchanged agreement still requires an exact CSV comparison.

Record each outstanding decision in the [reporting approval record](../DECISIONS.md#rp-1756--reporting-approval-record). Keep the report definition revision and the preview fingerprint together. An authorized employee must obtain written confirmation outside the platform. No external user access or delivery is available.

### High-dollar notifications

Finance selects a registered employer group, billed or approved amount, inclusive USD threshold and internal recipient. Review and confirm before saving. Opening Reports or refreshing alerts evaluates existing claims across runs. Revised rules evaluate the population again. Disabling a rule preserves its history. A failed inbox write rolls back. Refresh to retry without duplicating a recorded notice.

Only the selected Finance or Operations admin audience sees the notice in its inbox. The combined sandbox role can inspect both. No employer contact, external delivery or payment approval follows from a notice. Confirm thresholds and recipients with Finance before deployment.
