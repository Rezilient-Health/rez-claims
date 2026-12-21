# Fictional benefit comparison

```mermaid
flowchart TD
A[Benefits selects fictional plan inputs] --> B[Enter service or reversal]
B --> C{Unique active events and verified year openings?}
C -->|No| D[Request corrected balances or history]
D --> B
C -->|Yes| E[Rebuild services by date without reversed events]
E --> F[Apply smaller remaining individual or family deductible]
F --> G[Cap optional service copay at remaining allowance]
G --> H[Apply coinsurance to remainder and balance cents]
H --> I[Compare member and plan shares without posting]
I -->|Late service or reversal| B
```

This ordering is an isolated example. The HSA indicator does not change calculations. No member balance, plan provision, payment or claim is updated. Contract authority remains open under R06.
