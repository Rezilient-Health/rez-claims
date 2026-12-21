# Settlement, reconciliation and returns

```mermaid
flowchart TD
A[Compare bank trace and amount] --> B{Matches remittance?}
B -->|No| C[Request corrected bank confirmation]
C --> A
B -->|Yes| D[Confirm settlement and reconcile]
D -->|Bank return| E[Record reversal and preserve original 835]
E --> H{Return reference unique and ledger balanced?}
H -->|No| I[Finance investigates disputed posting and retains hold]
I --> H
H -->|Yes| F[Finance confirms the return without reissuing payment]
F --> G[Retain payment and return history]
```
