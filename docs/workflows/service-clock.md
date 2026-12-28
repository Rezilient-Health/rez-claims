# Queue ownership and service clocks

```mermaid
flowchart TD
XA{Session employee matches monitor and employer grant?} -->|No| C
XA -->|Yes| X[Check expected feed or operational alert]
X --> XB{Grant still current after read or error?}
XB -->|No| C
XB -->|Yes| T{Validate source, route and issue-specific payment evidence}
T -->|Missing feed| T1[Match employer, source and due slot. Verify receipt IDs and file hashes]
T1 --> F1[Failed file queue]
T -->|Failed delivery| F1
T -->|Late partner response| F2[External follow-up]
T -->|Finance issue| F3[Payment discrepancy queue]
T -->|Stalled or exhausted job| Job[Check attempts, last failure and availability of failure time]
Job --> F4
T -->|Other alert| F4[Use validated alert team]
T -->|Invalid or unauthorized| C
F1 --> AA{Publication failure?}
AA -->|Yes| AB[Retain first failure and affected response set across retries]
AB --> A[Bind employer revision and queue calendar]
AA -->|No| A
F2 --> A
F3 --> A
F4 --> A
A --> POLICY{Valid source team, one owner pair per queue and consistent hours per calendar revision?}
POLICY -->|No| C
POLICY -->|Yes| B{Authorized primary or backup?}
B -->|No| C[Deny access]
B -->|Yes| D[Replay confirmed history]
D --> VERIFY{Queue, calendar, target, wait and reminder agree with ownership and elapsed time?}
VERIFY -->|No| C
VERIFY -->|Yes| DA{Recovered before any action?}
DA -->|Yes| DB[Hide assignment and reject stale actions]
DA -->|No| DC[Separate primary, backup and closed assignments]
DC --> E{Service status}
E -->|Due soon| F[Remind primary]
E -->|Overdue| G[Flag backup]
E -->|Calendar missing| H[Obtain dated shifts]
E -->|Closed| I[Read history only]
F --> J[Primary reviews evidence]
G --> GA[Backup follows up with primary. No automatic reassignment]
GA --> J
E -->|Open or suspended| J
J --> MH{Handoff awaiting acknowledgment?}
MH -->|Yes| L
MH -->|No| K{Confirmed action}
K -->|Acknowledge| L[Accept assignment]
K -->|Transfer| M[Confirm named backup. Keep elapsed time and wait. Require new acknowledgment]
K -->|Wait| N[Show and apply queue wait policy]
K -->|Resume| O[Continue remaining time]
K -->|Close| P[Require acknowledgment and verified recovery]
L --> R{Scope, owner and observed evidence including receipt identity and content still current?}
M --> R
N --> R
O --> R
P --> AC{Which recovery evidence is required?}
AC -->|Intake| AD[Verify TA1 or both 999 and 277CA]
AC -->|835| AE[Verify publication, remittance, approval and ledger]
AC -->|Funding wait| AF{Approval, reservation, actor and ledger agree?}
AF -->|Deposit only or inconsistent| C
AF -->|Yes| R
AC -->|Dead letter| AJ{Original held and linked replay pricing verified?}
AJ -->|No| C
AJ -->|Yes| Attempts{Worker audit counts match both jobs?}
Attempts -->|No| C
Attempts -->|Yes| R
AC -->|Expected feed| TT{One verified receipt exclusive to this delivery and no other matches?}
TT -->|No| C
TT -->|Yes| R
AC -->|Late 835 reply or confirmation| LATE{Original 835 and matching response verified?}
LATE -->|Missing or pending| C
LATE -->|999 accepted| R
LATE -->|Rejected| REJECT{Operations recorded rejection review for this 835?}
REJECT -->|Yes, retain rejection| R
REJECT -->|No| C
AC -->|Reconciliation overdue| REC{Finance matched settlement, acceptance and ledger?}
REC -->|Yes| R
REC -->|No| C
AC -->|No verified recovery path| C
AD --> R
AE --> R
R -->|Changed| STALE[Reject stale action and discard prior confirmation]
STALE --> REVIEW[Review current owner and latest evidence before choosing again]
REVIEW --> S
R -->|Yes| QA{Session, employer, employee, role and workspace still valid at commit?}
QA -->|No| QB[Roll back action and audit together]
QA -->|Yes| Q[Record employee, source digest and evidence]
Q -->|Save response received| Proof{For closed cases, does the signed event match the feed, alert or posting evidence?}
Proof -->|Yes or still open| D
Proof -->|No| Disputed[Withhold the board and verify the source history]
Q -->|Response lost| S[Refresh history before another decision]
K -->|Request interrupted| S
S --> SA{History refreshed?}
SA -->|No| SB[Retry history without resending the action]
SB --> S
SA -->|Updated| D
SA -->|Same case and evidence unchanged| SC[Review the draft reference and confirm again]
SC --> J
```

Internal pilot only. The primary role confirms each change manually. A backup can inspect the case but needs a recorded transfer and fresh acknowledgment before handling it. Closing the service item cannot resolve the underlying claim or move funds. Notification targets are read-only. Production roles, calendars, deadlines, suspension rules and escalation contacts require approval.

Verify the originating alert team before applying queue assignments. A missing 835 acceptance stays with Operations even when the reported difference involves payment. A confirmed payment mismatch routes to the payment discrepancy queue. Compare original primary and backup assignments across the same queue and revision before replaying each handoff. If they disagree, withhold the board and verify the policy and source alerts.

Open **Service clock** for the calendar, target, reminder, waiting policy, revision and last check. Elapsed minutes round down for display only. A transfer preserves service time. Overdue status survives a later pause. Verify the calendar before relying on a deadline.

For a delayed 835, the trusted internal host identifies the original document and, for an unconfirmed response, the specific archived receipt. Recording a response requires separate review. Operations can close a rejection follow-up only after documenting the rejection review. The original rejection remains in history. Finance verifies settlement and reconciliation separately. Neither action establishes Epic posting. A missing alert, changed evidence or unverified outcome cannot close a case.

If access changes during a save, the service discards the action and its paired audit entry together. Check the current employer and reopen the queue with a fresh grant before reviewing the case again. A valid browser session alone cannot authorize a changed assignment. The same grant check protects preparation of posting history exports.

For an exhausted pricing job, Engineering verifies the original failure and linked replay before closing the alert. Each job needs one queue record, one start per attempt, one retry or lease recovery per nonfinal attempt and the correct final outcome. If counts disagree, restore the missing evidence and recheck. A replay leaves the original hold and payment unchanged.
