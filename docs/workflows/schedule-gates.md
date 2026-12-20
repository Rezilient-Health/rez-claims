# Fee schedule processing controls

```mermaid
flowchart TD
A[Verified archive and registered control] --> B{Group and setting enabled?}
B -->|No| C[Hold for scope review]
B -->|Yes| D{Original bill?}
D -->|Replacement or void| E[Require a unique scoped original]
E --> F{Prior payment or 835?}
F -->|Yes| G[Finance reviews reversal and return exposure]
F -->|No| H[Check corrected lines or confirm void]
D -->|Original| I{Signed schedule covers every line?}
I -->|Missing or competing rate| J{New authorized terms?}
J -->|No| K[Pricing requests evidence and holds]
J -->|Yes| L[Manual comparison or optional assistance]
I -->|Zero or unsupported| M[Verify pricing basis and policy]
I -->|Unique matches| N[Pricing checks dated entries]
L --> N
N --> O{Current revision and explicit employee confirmation?}
O -->|No| P[Keep held and refresh evidence]
O -->|Yes| Q[Record finding and preserve other holds]
G --> R[Compare 835 and bank evidence separately]
R --> S[Human reconciliation review]
```

No step releases a claim, transfers money, overwrites a prior adjudication or sends a file.
