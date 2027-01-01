# Duplicate investigation

```mermaid
flowchart TD
A[Verify receipt and control history] --> T{Transport replay or control conflict?}
T -->|Replay| TR[Link original receipt without a new job]
T -->|Control conflict| TC[Quarantine and verify source]
T -->|New| U{Declared correction?}
U -->|Yes| CU[Verify linked original and correction authority]
U -->|No| B{Same reference, patient, provider, dates and submitted terms?}
B -->|Yes| PARTY{Patient, subscriber and relationship evidence unchanged?}
PARTY -->|No| P
PARTY -->|Yes| C[Reject duplicate and preserve original]
C --> CHECK{Exact duplicate with matching source, prior claim and published responses?}
CHECK -->|Verified| CONFIRM[Compare both submissions and confirm the finding]
CONFIRM --> DONE[Close review only. Preserve rejection without payment or 835]
DONE -->|Evidence changed| INVALID
CHECK -->|Disputed| INVALID
B -->|No| D{Same member and billing provider with a reused reference or matching dated services?}
D -->|No| E[Continue review]
D -->|Yes| PAIR[Hold even if dates changed. Prefer a dated reference or matching encounter over a date-only change]
PAIR --> P{Pricing job outcome}
P -->|Lease replaced| L[Leave new lease intact and continue other claims]
L --> P
P -->|Attempts exhausted| M[Keep duplicate and technical holds. Operations verifies recovery]
M --> N[Recheck in a linked run while preserving the original holds]
N --> A
P -->|Priced| ACK{Both claims have consistent intake responses and publication evidence?}
ACK -->|No| INVALID[Withhold comparison and send disputed history to Operations]
ACK -->|Yes| PRIOR{Are all saved comparisons current and verified?}
PRIOR -->|Unverified history| INVALID
PRIOR -->|Earlier claim changed| UPDATE[Claims Review saves a reassessment linked to the original finding]
UPDATE --> PRIOR
PRIOR -->|Yes or none saved| F[Compare patient and subscriber evidence, services, coding and charges]
F -->|Distinct visit confirmed| R{One matching reviewer audit in lifecycle order?}
R -->|Yes| E
R -->|No| H[Hold payment and report the evidence mismatch to Operations]
F -->|Same visit| C
F -->|Unclear| G[Hold for specialist evidence]
```
