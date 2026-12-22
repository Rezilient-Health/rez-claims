# Payment authorization and funding

```mermaid
flowchart TD
A[Pricing confirms original service comparison. Payment stays blocked] --> J{Lookup enabled for verified scope?}
J -->|No| K[Finance holds and verifies directory]
J -->|Yes| L{One approved billing NPI and TIN mapping for all service dates?}
L -->|Missing expired conflicting or revoked| K
L -->|Yes| M[Finance independently verifies payee and separate bank enrollment]
M -->|New or changed| V[Finance records pending revision and blocks earlier enrollment]
V --> W{Different Finance employee confirms unchanged directory and revision?}
W -->|No| K
W -->|Yes| N
M -->|Withdrawal| X[Revoke current version and preserve decisions]
X --> K
M -->|Unconfirmed| K
M -->|Confirmed| N{Current enrollment and independent Finance confirmation?}
N -->|Pending changed expired or revoked| K
N -->|Exact revision verified| P{Separate positive claim approval and funding authority?}
P -->|No| Q[Hold for claims review and Finance authority]
P -->|Yes| B[Group eligible payments]
B --> C{Employer funds available?}
C -->|No| D[Hold and confirm replenishment]
D --> C
C -->|Yes| E[Reserve employer funds]
E --> F[Independent payment authorization]
F -->|Approved| G[Initiate payment to verified provider]
F -->|Rejected| H[Review payout exception]
G --> T{Confirmed amount, reference and status?}
T -->|Missing or contradictory| U[Finance holds funds and checks status by original reference only]
U --> T
T -->|Rejected| H
T -->|Accepted or settled| I[Track bank trace and remittance]
```
