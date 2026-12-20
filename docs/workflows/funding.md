# Payment authorization and funding

```mermaid
flowchart TD
A[Approved positive claim] --> B[Group eligible payments]
B --> C{Employer funds available?}
C -->|No| D[Hold and confirm replenishment]
D --> C
C -->|Yes| E[Reserve employer funds]
E --> F[Independent payment authorization]
F -->|Approved| G[Initiate payment to verified provider]
F -->|Rejected| H[Review payout exception]
G --> I[Track bank trace and remittance]
```
