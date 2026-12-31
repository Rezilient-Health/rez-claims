# Escalation and assisted review

```mermaid
flowchart TD
Login{Employee access mode} -->|Test connector enabled| Redirect[Start sign-in with state, nonce and PKCE]
Redirect --> Callback{Assigned employee and valid single-use callback?}
Login -->|Offline rehearsal| Callback
Login -->|Connector disabled| Closed[No identity provider request]
Callback -->|No| Denied[Record denial or cancellation. No workspace]
Callback -->|Yes| Grant{One current internal grant for this employer?}
Grant -->|No| Denied
Grant -->|Yes| AccessSession[Record issuance and recheck access]
AccessSession --> Allowed{Current session and grant still valid?}
Allowed -->|Scoped test connector| ScopeOnly{Assigned review grant?}
ScopeOnly -->|No| IdentityOnly[Identity check only]
ScopeOnly -->|Yes| Work[Employer schedule inbox]
Work --> A
Allowed -->|Existing internal queue| TeamView
Allowed -->|No| End[Block access. Require fresh sign-in]
AccessSession --> Logout[Sign out and persist revocation]
Logout --> End
AccessSession --> AccessStop[Stop sign-in and discard pending callbacks and sessions]
AccessStop --> End
TeamView[Choose Integration, Operations, Benefits, Claims Review or Finance] --> WorkList[Count each assigned claim once per view and filter alerts before paging]
WorkList --> SharedClaim[Open the same claim review as Recent activity]
SharedClaim --> A
SharedClaim -->|Intake rejected| Exception[Review exception]
Exception --> Pattern{One known issue with permitted guidance?}
Pattern -->|Yes| Compare[Suggest the matching comparison against original records]
Pattern -->|No| Checklist[Show the standard evidence checklist]
Compare & Checklist --> Confirm[Integration checks the receipt and acknowledgment before any correction]
Confirm --> Routes
SharedClaim --> Routes[Identify each task owner and compare the current evidence]
Routes --> Known{Is a standard check conclusive?}
Known -->|Yes| Normal[Follow the existing rule and retain independent holds]
Known -->|No| RouteSource{Who can supply the missing evidence?}
RouteSource -->|Internal| Internal[Owner reviews source records and requests a verified finding]
RouteSource -->|Source coding| CodingSource[Claims Review verifies the discrepancy with WakeMed Revenue Integrity]
RouteSource -->|Delivery| Gateway[Integration checks pickup and acknowledgment with FinThrive]
RouteSource -->|Eligibility or funding| Payer[Benefits or Finance verifies the responsible payer]
Internal & CodingSource & Gateway & Payer --> ContactDraft[Review a minimal draft and use the approved channel outside the app]
ContactDraft --> Reply{Matching dated response available?}
Reply -->|No| Held[Keep held and escalate conflicting or overdue evidence to the team lead]
Reply -->|Yes| Revalidate[Recheck the affected rule. Preserve separate authorization for any payment] --> A
WorkList --> EvidenceRoute[Open specialist alerts at the relevant exception or payment evidence]
A[Check role and claim revision] --> B[Select question and affected lines]
A --> Scope{Specialist viewing their own mixed-file holds?}
Scope -->|Yes| Read{Current hold list available?}
Read -->|No| Retry[Show unavailable. Retry without changing team or claim state]
Retry --> Read
Read -->|Yes| Holds[Show verified holds separately from filtered claims]
Holds --> B
A --> Prior[Check for independent evidence tasks]
Prior -->|Prior claim changed while held| Reassess[Claims reviewer reassesses the prior finding]
Reassess --> B
Prior -->|Original 837 or comparison disputed| Integrity[Keep independent Operations checks visible alongside reassessment]
Integrity --> N
A --> Session{Same employee, role and workspace before each review write commits?}
Session -->|No| Rollback[Roll back decision, claim changes and audit together. Reload current evidence]
Rollback --> A
Session -->|Yes| Route{Do signed actions account for each revision, owner and open referral?}
Route -->|No| Repair[Stop the update. Operations checks the audit trail and assigned team]
Repair --> Rollback
Route -->|Yes| Save[Retain only the confirmed action and its audit history]
Save --> History{Authorized claim history matches findings, reasons, signed reviews and ledger postings?}
History -->|Yes| Export[Allow scoped audit CSV without notes or patient details]
History -->|No| Stop[Withhold download and refresh the claim]
B --> Existing{Same specialist team and signed finding on unchanged evidence in this escalation?}
Existing -->|Yes, including after transfer back| Resume[Resume the finding without a duplicate investigation or signature]
Resume -->|Assisted zero-pay return on latest Pricing finding| ReturnCheck[Record separate evidence check for return to Claims]
ReturnCheck --> HC
Resume -->|Manual return| HC
Resume -->|Information missing| G
Existing -->|No| Q{Evidence for the current question}
Q -->|Missing or disputed| N[Identify owner and missing source]
N --> W{New evidence available}
W -->|No| P[Keep held for internal follow-up]
W -->|Yes| A
Q -->|Established check| D[Confirm review and inspect cited recommendation]
Q -->|Interpretation needed| Source{New comparison evidence verified in time?}
Source -->|No| N
Source -->|Yes| R{Organization permits assistance and reviewer selected it?}
R -->|Session closed or access changed| A
R -->|Manual or assistance unavailable| C[Review same sources and record finding]
T -->|Invalid, timed out or switched to manual| C
T -->|Revision changed| A
R -->|Synthetic evaluation only| T{Validated finding}
T -->|Insufficient or conflicting| N
T -->|Supported| D
D -->|Decline| Manual[Open manual review for this claim and keep the team choice explicit]
D -->|No confirmation response| Readback[Refresh claim and check the exact audit event without retrying]
Readback -->|Exact event or confirmed absence on current revision| Manual
Readback -->|Conflicting sign-off or evidence| Unknown
Readback -->|Unavailable or changed| A
Manual --> C
D -->|Approve suggestion| AA{Same signed review, employee, team, revision and evidence?}
AA -->|No or declined| X
AA -->|Lost final response| Saved{Exact signed review and resulting action on refreshed claim?}
Saved -->|Yes| Recorded[Show saved action and current owner without resending]
Saved -->|Unverified| Unknown[Check audit history before another decision]
AA -->|Confirmed referral| E[Assign Benefits or Pricing]
AA -->|Confirmed specialist note| F
C -->|Specialist needed| E
C -->|Missing source| N
E --> F[Record finding and evidence]
E -->|Benefits opens plan review| Draft{Unsaved specialist note?}
Draft -->|Keep editing| Reconfirm[Restore note and require fresh confirmation before return]
Reconfirm --> F
Draft -->|Empty or explicitly discarded| Plan[Review plan request separately]
Plan -->|Back without submitting| Reconfirm
Plan -->|Confirmed request| P
F -->|Unresolved| G[Keep escalated with next action]
F -->|Confirmed| HC{Original 837, acknowledgments, dated pricing and current holds verified?}
HC -->|Changed or missing| G
HC -->|Yes, including any duplicate pair and resolution| H[Sign return to reviewer]
H --> I[Reviewer evaluates remaining holds]
I -->|Same evidence| J[Keep hold and compare updated references]
J -->|New question from reviewer| E
J -->|Revised evidence| A
C -->|Findings complete| I
I --> Gate{Holds cleared, revisions complete and every escalation signed back?}
Gate -->|No| HoldReview[Stop the action. Restore missing evidence or obtain specialist confirmation]
HoldReview --> A
Gate -->|Yes| VerifyNext[Recheck before approval, reservation, payout initiation and 835 publication]
VerifyNext -->|Evidence changed| HoldReview
VerifyNext -->|Verified| ContinueReview[Apply remaining role, pricing and payment controls]
I --> U[Admin or observer reviews the single claim timeline]
U --> ARCHIVE{One valid receipt event, ordered controls and consistent duplicate lineage?}
ARCHIVE -->|No| ASK[Ask Operations to verify the archive. Withhold history download]
ARCHIVE -->|Yes| ORIGINAL[Inspect receipt event, UTC timestamp and file digest]
ORIGINAL --> AB{Export scope}
AB -->|Review only| V{Confirmed export and current verified evidence?}
AB -->|Claim history| AC{Receipt event ID and time, claim revisions, ledger and remittance match?}
AC -->|Yes| V
AC -->|No| X
V -->|No| X[Withhold download and refresh]
V -->|Yes| VerifyFinding[Verify roster, plan and supporting evidence against the linked audit event]
VerifyFinding --> Attribution{Worker actions separate from employee decisions?}
Attribution -->|No| Stop
Attribution -->|Yes| PREPARE[Record scope, actor, claim revision, row count and file digest with preparation]
PREPARE --> Y{Current session, confirmation, claim, receipt digest and row count match?}
Y -->|Yes| Match{Revisions, actions, roles, amounts and linked decisions match the selected history?}
Match -->|No| X
Y -->|No| X
Match -->|Yes| BYTES{Exact CSV bytes match the prepared digest?}
BYTES -->|No| X
BYTES -->|Yes| Z[Start download and show revision, record count and digest]
```

[Guided assistance instructions](../GUIDED_ASSISTANCE.md) cover read-only synthetic evaluation. The comparison adapter remains offline. Human decisions and manual work remain available independently.

### Trace the original receipt

Open **Audit trail** on an Operations claim. Search for **archived** or **duplicate file** and open **Receipt evidence**. The archive event identifies the system action on this receipt. A duplicate receipt records another delivery of the file. It does not decide whether two services represent the same encounter.

Compare the event ID, recorded UTC time and file digest with the receipt row of **Claim history**. Review-only exports omit that row. Both exports require consistent archive history. When receipt evidence is unavailable, Operations should verify the source, duplicate link and control events before retrying. Other claim steps remain visible.

### Verify a prepared export

An authorized administrator or observer chooses **Review only** or **Claim history** and confirms the selected claim. Both paths preserve the employee, simulated role or unverified legacy attribution recorded at each step. A preparation event stores the requesting role and available employee reference, claim, scope, time, claim revision, number of data rows and SHA-256 of the exact CSV. Previous preparation events retain unknown file details. The event records preparation only. It cannot prove the browser saved a file.

Compare the displayed revision and row count with the export event. The count excludes the header. Compare the file hash before opening or resaving the CSV in a spreadsheet, since changing line endings changes the digest. The browser checks the file and current session before starting a download. If the check fails, refresh the claim and confirm again. Exports exclude free-text notes, raw claim files, patient names and bank details.
