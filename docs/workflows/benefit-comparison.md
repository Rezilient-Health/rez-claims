# Fictional benefit comparison

```mermaid
flowchart TD
A[Benefits selects fictional plan inputs] --> B[Enter service or reversal]
B --> C{Unique active events and verified year openings?}
C -->|No| D[Request corrected balances or history]
D --> B
C -->|Yes| E[Rebuild services by date without reversed events]
E --> J{Family deductible design?}
J -->|Embedded| F[Apply smaller remaining individual or family deductible]
J -->|Aggregate| K[Apply remaining shared family deductible]
K --> G
F --> G[Cap optional service copay at remaining allowance]
G --> H[Apply coinsurance to remainder and balance cents]
H --> I[Compare member and plan shares without posting]
I --> T{Multiple active services on one date?}
T -->|Yes| R[Reverse ties and compare service costs against entry order]
T -->|No| J1
R --> J1[Compare closing subscriber, dependent and family credits for each changed year]
J1 -->|Late service, reversal or corrected opening| B
```

This ordering is an isolated example. The HSA indicator does not change calculations. No member balance, plan provision, payment or claim is updated. Contract authority remains open under R06.
