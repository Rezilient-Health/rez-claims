# Epic posting and financial review

```mermaid
flowchart TD
A[Finance retrieves archived 835 and separate HB or PB report] --> B{Authorized source and matching batch?}
B -->|Missing or conflicting| C[Request corrected posting evidence]
B -->|Yes| D[Confirm dated report and compare claim and service references]
D --> E{All services and adjustments match?}
E -->|Missing or unmatched| F[Trace Epic workqueue and request a new report]
E -->|Partial, zero or excess| G[Investigate payment discrepancy]
E -->|Reversed| H[Trace original posting and bank return]
E -->|Full| I[Compare bank, ledger and payment trace]
I --> J{All amounts agree?}
J -->|No| G
J -->|Yes| K[Present comparison for independent Finance review]
H --> G
G --> L[Finance acknowledges discrepancy and retains original posting]
L --> M[Request corrected report and record wait]
M --> N{Newer report matches all lines, trace and adjustments?}
N -->|No| M
N -->|Yes| O[Resume and confirm service closure only. No payout or correction]
O --> P[Finance confirms closed history and prepares internal audit extract]
```
