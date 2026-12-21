# Partner certification

```mermaid
flowchart TD
A[Admin selects a saved Test template and one direction] --> B[Confirm enrollment contacts guide paired files test date and criteria]
B --> C[Record dated result and unique reference for each case]
C --> D{All seven cases passed?}
D -->|No| E[Record failures or written decline and arrange retest]
E --> C
D -->|Yes| F[Admin records separate written response for this direction]
F -->|Declined| E
F -->|Accepted| G[Preserve test evidence only. Epic posting and live release remain gated]
G -->|New profile or test plan| B
```

Use separate records for inbound 837P, inbound 837I and outbound 835. Confirm the observed outcome against the criteria for acceptance, rejection, missing file, duplicate, correction, pickup and replay. A passing rejection test means the expected rejection occurred. Record written replies internally. External contacts have no workspace access.
