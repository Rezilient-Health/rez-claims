# Epic posting and financial review

```mermaid
flowchart TD
Examples[Generated 837 and 835 comparison only] --> Keys{Valid references and distinct modifiers within the limit of four?}
Keys -->|No| Stop[Stop comparison and inspect source fields]
Keys -->|Yes| Compare[Compare references and amounts without inferring Epic posting]
A[Finance retrieves archived 835 and separate HB or PB report] --> B{Authorized source and matching batch?}
B -->|Missing or conflicting| C[Request corrected posting evidence]
B -->|Yes| Window{Local observation from 835 send through Finance review, including fractional seconds?}
Window -->|No| C
Window -->|Yes| Import{Independent Epic import result for this HB or PB report?}
Import -->|Missing| C
Import -->|Rejected| Reject[Finance reviews rejection with WakeMed before correction]
Reject --> L
Import -->|Accepted| Release{Distinct Cash Management release after import and by observation?}
Release -->|Pending| Wait[Finance requests release evidence from WakeMed and withholds posting totals]
Wait --> L
Release -->|Verified| Refs{One observation time per report with independent report, workqueue and event IDs?}
Refs -->|No| C
Refs -->|Yes| Staff{Posting IDs distinct from current and prior Finance staff IDs?}
Staff -->|No| C
Staff -->|Yes| D[Match TRN02, CLP01, CLP07 and REF 6R to the dated report]
D --> Service{Procedure, ordered modifiers, date, units and applicable revenue match?}
Service -->|No| Seen[Identify SVC or DTM differences and keep observed cents unallocated]
Seen --> F
Service -->|Yes| Queue{Open Epic workqueue entry?}
Queue -->|Reversal| T
Queue -->|Other dispute| F
Queue -->|No| V[Compare SVC03 payment with each CO 45 and PR 3 adjustment separately]
V --> E{All services and adjustments match?}
E -->|Missing or unmatched| F[Preserve unmatched rows, withhold totals and trace the Epic workqueue]
E -->|Partial, zero or excess| G[Investigate payment discrepancy]
T{Verified earlier posting for this service and event with no open workqueue?}
T -->|No| C
T -->|Yes| Proof{Original report and saved Finance comparison agree on service, event, amount and disposition?}
Proof -->|No| C
Proof -->|Yes| H[Compare original posted amount and independent bank return]
E -->|Full| Traces{Unique claim traces distinct from bank and return references across the run?}
Traces -->|No| Conflict
Traces -->|Yes| History{Approval, reservation, settlement, 835 release and acknowledgment verified before reconciliation?}
History -->|Missing, conflicting or reused| Conflict[Route disputed history to Finance under RP-1802 and withhold sign-off]
Conflict --> C
History -->|Yes| Actors{Designated reviewer approved before designated approver reserved funds?}
Actors -->|No| Conflict
Actors -->|Yes| I[Compare submitted charges, allowance, ledger, bank, 835 and posted amounts]
I --> Independent{Posting report, workqueue and events independent of batch, claim, document, reservation and payment evidence IDs?}
Independent -->|No| C
Independent -->|Yes| J{All amounts agree?}
J -->|No| G
J -->|Yes| K[Present comparison for independent Finance review]
H --> L
G --> L[Finance owns every step with posting evidence. General queue backup cannot take over]
L --> M[Request corrected report and record wait]
M --> N{Newer report verifies import, release and all lines, trace and adjustments?}
N -->|No| M
N -->|Yes| U{Every reviewed report retained and reversal linked to earlier service posting?}
U -->|No| C
U -->|Yes| O[Resume and confirm service closure only. No payout or correction]
O --> P[Finance reviews closed history and confirms audit export]
P --> Q{Same employee, case, 837 and 835 sources and posting evidence?}
Q -->|No| R[Withhold file and refresh access and history]
Q -->|Yes| TQ{Session still valid at commit?}
TQ -->|No| TR[Roll back export preparation]
TR --> R
TQ -->|Yes| S[Record preparation and check session again before download]
```
