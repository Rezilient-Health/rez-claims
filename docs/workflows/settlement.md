# Settlement, reconciliation and returns

```mermaid
flowchart TD
A[Compare bank trace and amount] --> B{Matches remittance?}
B -->|No| C[Request corrected bank confirmation]
C --> A
B -->|Yes| D[Confirm settlement and reconcile]
D -->|Bank return| E[Record reversal and preserve original 835]
E --> F[Finance investigates and records resolution]
F --> G[Retain payment and return history]
```
