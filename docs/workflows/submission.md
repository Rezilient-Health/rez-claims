# 837 claim types and routing

```mermaid
flowchart TD
A[Verified test envelope] --> B{Recognized medical profile?}
B -->|No| C[Operations holds for scope review]
B -->|Yes| D[Isolate claim and service lines]
D --> Shape{Extra value after the CLM05 frequency?}
Shape -->|Yes| Repair[Hold for source verification before pricing or original linkage]
Repair --> F
Shape -->|No| SCOPE{Statement in header and service dates and controls after the corresponding service?}
SCOPE -->|No| Repair
SCOPE -->|Yes| Header{Original F8 control confined to claim header outside entity, coverage and service loops?}
Header -->|No| Repair
Header -->|Yes| Ref{Each supplied REF 6R nonblank, once per line and unique within the claim?}
Ref -->|No| Repair
Ref -->|Yes or omitted| E{Complete and balanced?}
E -->|No| F[Operations requests corrected evidence]
E -->|Yes| G{Identity and payer clear?}
G -->|No| H[Benefits checks enrollment or payer order]
G -->|Yes| I{Bill frequency}
I -->|Original| J[Check dependent and professional or facility terms]
I -->|Replacement or void| K[Require a unique original and settlement history]
I -->|Interim or late| L[Compare stay and prior bills]
I -->|Nonpayment| M[Confirm reporting policy]
K --> SOURCE{Does scoped history identify the same original as the assigned payer control?}
SOURCE -->|Missing or conflicting| F1
SOURCE -->|Yes| V{Prior offset or authorization on another claim?}
V -->|Yes| N[Finance reviews prior financial effects]
V -->|No| U{Original linked to a different receipt or claim?}
U -->|Yes| F1[Claims reviewer verifies original before continuing]
F1 --> Q
U -->|No or same claim retry| P
J -->|Authorization supplied| R[Benefits checks authorization scope]
R --> O[Pricing verifies line exceptions]
J -->|Drug detail| T[Hold for verified ASP and unit terms]
J --> O
O --> S[Check time, units, lab, transport or revenue terms]
S --> P[Human verifies evidence before disposition]
L --> P
M --> P
N --> P
P -->|Dispute opened| Case[Record reason, evidence, amount, owner and deadline]
Case -->|Appeal received or internal escalation| Independent[Another team member reviews the evidence]
Independent -->|No change| Closed[Close dispute only. Payment stays held]
Independent -->|New verified adjustment| Proposal[Finance proposes a correction for independent authorization]
Proposal -->|Declined| Held[Keep hold. Never reuse a declined proposal]
Proposal -->|Approved| Stage[Stage internally only. No payment or outbound release]
F --> Q[Resume on corrected evidence]
H --> Q
Q --> D
```

The synthetic replay identifies review tasks. Each role can review the same evidence manually. No task signs a decision or moves money. External documents require internal verification.
