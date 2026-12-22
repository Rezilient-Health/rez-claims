# Queue ownership and service clocks

```mermaid
flowchart TD
XA{Current employee and employer grant?} -->|No| C
XA -->|Yes| X[Check expected feed or operational alert]
X --> XB{Grant still current after read or error?}
XB -->|No| C
XB -->|Yes| T{Validate source and route}
T -->|Missing feed or failed delivery| F1[Failed file queue]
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
A --> B{Authorized primary or backup?}
B -->|No| C[Deny access]
B -->|Yes| D[Replay confirmed history]
D --> DA{Recovered before any action?}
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
L --> R{Scope, owner and evidence digest still current?}
M --> R
N --> R
O --> R
P --> AC{Published response set?}
AC -->|Intake| AD[Verify TA1 or both 999 and 277CA]
AC -->|835| AE[Verify publication, remittance, approval and ledger]
AC -->|Other case| R
AD --> R
AE --> R
R -->|No| C
R -->|Yes| Q[Record employee, source digest and evidence]
Q -->|Save response received| D
Q -->|Response lost| S[Refresh history before another decision]
S --> D
```

Internal pilot only. The primary role confirms each change manually. A backup can inspect the case but needs a recorded transfer and fresh acknowledgment before handling it. Closing the service item cannot resolve the underlying claim or move funds. Notification targets are read-only. Production roles, calendars, deadlines, suspension rules and escalation contacts require approval.
