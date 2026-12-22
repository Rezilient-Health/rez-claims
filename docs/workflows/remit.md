# 835 delivery and response

```mermaid
flowchart TD
A[Agreed payment milestone] --> B{Trace, payee, claims and services balance?}
B -->|No| I[Finance checks source evidence and liability revision]
I --> B
B -->|Yes| P{Every service matches the approved payment allocation and revision?}
P -->|No| I
P -->|Yes| Mods{Ordered service modifiers agree?}
Mods -->|No| Rate[Pricing reviews original service and reprices corrections]
Rate --> B
Mods -->|Yes| J{Release authorized for this route?}
J -->|No| K[Retain test evidence without delivery]
J -->|Yes| Proof{Prior approvals match trace index or archived 835 after pickup?}
Proof -->|Missing or disputed| O
Proof -->|Verified or first release| N{Payment trace and interchange control}
N -->|New pair| C[Rezilient places 835 in outbound S3]
N -->|Existing release| L
N -->|Conflicting pair| O[Finance checks archived approval and holds delivery]
C --> D{Verified FinThrive pickup?}
D -->|Missing or late| L[Operations checks the original delivery without resending]
L --> D
D -->|Yes| E{Response matches?}
E -->|Missing| M[Track reply deadline and follow up]
M --> E
E -->|Accepted| F[Record acknowledgment]
E -->|Unmatched| U[Verify exchange evidence and keep the response clock running]
U --> E
E -->|Rejected| G[Review TA1 or 999 and preserve original]
G --> H[Verify corrected response before reconciliation]
H --> F
```
