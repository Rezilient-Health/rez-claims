# Escalation and assisted review

```mermaid
flowchart TD
A[Review evidence] --> B{Use assistance?}
B -->|No| C[Manual findings]
B -->|Yes| D[Confirm review and inspect cited recommendation]
D -->|Decline| C
D -->|Approve referral| E[Assign Benefits or Pricing]
C -->|Specialist needed| E
E --> F[Record finding and evidence]
F -->|Unresolved| G[Keep escalated with next action]
F -->|Confirmed| H[Sign return to reviewer]
H --> I[Reviewer evaluates remaining holds]
C -->|Findings complete| I
```
