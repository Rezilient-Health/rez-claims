# Enrollment and patient identity

```mermaid
flowchart TD
A[Admin registers employer and dated plan route] --> K{Compare claim types?}
K -->|Off| B[Record dated coverage for the patient]
K -->|Yes| L[Admin confirms network and forms for current group revision]
L --> B
C[Identify the patient from the 837] --> CHECK{Encounter and individual evidence agree?}
CHECK -->|No| STOP[Withhold the identity link and verify original receipt]
CHECK -->|Yes| D{Unique enrollment on service date?}
B --> D
D -->|Yes| J{Roster evidence covers the service date?}
J -->|Outdated| R[Hold affected claim and show cutoff by service line]
R --> S[Benefits obtains an updated eligibility roster]
S -->|Dated evidence available| G
S -->|Still missing| I
J -->|Yes| E[Resolve plan and provider route]
D -->|Missing or conflicting| F[Hold and request coverage history]
F --> G[Benefits compares dated response with patient record]
G -->|Verified| H[Return for eligibility recheck]
G -->|Unresolved| I[Keep hold and document missing evidence]
```
