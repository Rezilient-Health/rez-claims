# 835 delivery and response

```mermaid
flowchart TD
A[Agreed payment milestone] --> B{Trace, payee, claims and services balance?}
B -->|No| I[Finance checks source evidence and liability revision]
I --> B
B -->|Yes| J{Release authorized for this route?}
J -->|No| K[Retain test evidence without delivery]
J -->|Yes| C[Rezilient places 835 in outbound S3]
C --> D{Verified FinThrive pickup?}
D -->|Missing or late| L[Operations checks the original delivery without resending]
L --> D
D -->|Yes| E{Response matches?}
E -->|Missing| M[Track reply deadline and follow up]
M --> E
E -->|Accepted| F[Record acknowledgment]
E -->|Unmatched or rejected| G[Review TA1 or 999 and preserve original]
G --> H[Verify corrected response before reconciliation]
H --> F
```
