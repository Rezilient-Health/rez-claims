# Settlement, reconciliation and returns

```mermaid
flowchart TD
Journal{Run ledger present with verified balances?} -->|No| Missing[Pause totals and payment register downloads. Finance verifies the ledger before retrying]
Missing --> Journal
Journal -->|Yes| Funding{Opening or replenishment matches journal and Finance audit?} -->|No| Pause[Withhold balances and verify funding for the entire account]
Pause --> Funding
Funding -->|Yes| Chain{Same claim and full amount in order from reservation through each recorded step?}
Chain -->|No| Pause
Chain -->|Yes| A[Compare bank trace and amount]
A --> Independent{Local bank reference distinct from every claim trace?}
Independent -->|No| C
Independent -->|Yes| Source{Do original ledger references agree with current settlement and return history?}
Source -->|No| Block[Keep both references unavailable. Finance checks original posting and source history]
Block --> I
Source -->|Yes| R{Reference already posted?}
R -->|Yes| S{Same posting with valid claim, group and ledger evidence?}
S -->|Yes| T[Acknowledge retry without another posting or 835]
S -->|No| I
R -->|No| B{Matches remittance?}
B -->|No| C[Request corrected bank confirmation]
C --> A
B -->|Yes| Check{Finance session still valid before each posting or review commits?}
Check -->|No| Stop[Roll back local changes. Sign in and verify current bank evidence]
Stop --> A
Check -->|Yes| D[Confirm settlement and reconcile]
D -->|Bank return| E[Record reversal and preserve original 835]
E --> H{Distinct settlement and return references across all runs and ledger balanced?}
H -->|No| I[Finance verifies both disputed postings and holds affected balances]
I --> A
H -->|Yes| F[Finance confirms the return without reissuing payment]
F --> G[Retain payment and return history]
Demo[Demo only · Return confirmation interrupted] --> Fresh{Can Finance refresh the claim?}
Fresh -->|No| Offline[Pause decisions and refresh without posting]
Offline --> Fresh
Fresh -->|Yes| Proof{Same run and revision, verified return and zero net paid?}
Proof -->|Yes| Done[Show recorded outcome and do not resubmit]
Proof -->|No| Inspect[Inspect the latest action before deciding again]
```
