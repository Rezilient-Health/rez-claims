# Duplicate investigation

```mermaid
flowchart TD
A[Verify receipt and control history] --> T{Transport replay or control conflict?}
T -->|Replay| TR[Link original receipt without a new job]
T -->|Control conflict| TC[Quarantine and verify source]
T -->|New| U{Declared correction?}
U -->|Yes| CU[Verify linked original and correction authority]
U -->|No| B{Same reference, patient, provider, dates and submitted terms?}
B -->|Yes| C[Reject duplicate and preserve original]
B -->|No| D{Reference reused or similar encounter?}
D -->|No| E[Continue review]
D -->|Yes| F[Compare linked service lines, coding, charges and visit evidence]
F -->|Distinct visit confirmed| R{One matching reviewer audit in lifecycle order?}
R -->|Yes| E
R -->|No| H[Hold payment and report the evidence mismatch to Operations]
F -->|Same visit| C
F -->|Unclear| G[Hold for specialist evidence]
```
