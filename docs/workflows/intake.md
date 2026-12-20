# 837 intake and validation

```mermaid
flowchart TD
A[Receive 837 from FinThrive] --> B[Archive original and verify receipt]
B --> C{Valid interchange and controls?}
C -->|No| D[Quarantine and record rejection]
D --> E[Correct source and submit a new linked file]
C -->|Yes| F[Parse claims and issue intake responses]
F --> G[Check duplicates and identity]
G -->|Individual run| H[Queue accepted claims]
G -->|Mixed file| J{Claim passed intake?}
J -->|No| K[Keep intake hold or rejection and skip eligibility]
J -->|Yes| L[Verify patient link and compare each service date]
L --> M{One continuous group and plan?}
M -->|Missing or conflicting| N[Benefits checks enrollment and submitted group]
M -->|Yes| O{Registered roster and history verified?}
O -->|No| P[Admin checks audit and imported version]
O -->|Yes| Q{Member employer engagement Raleigh and provider checks pass?}
Q -->|No| R[Benefits reviews dated exceptions]
Q -->|Yes| S[Pricing verifies site and dated route before schedule selection]
S --> T[Read only comparison with no pricing or financial posting]
H -->|Processing error| I[Retry with the same receipt]
I --> H
```
