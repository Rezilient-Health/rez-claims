# Enrollment and patient identity

```mermaid
flowchart TD
A[Register employer group and plan route] --> B[Record dated coverage for the patient]
C[Identify the patient from the 837] --> D{Unique enrollment on service date?}
B --> D
D -->|Yes| J{Roster evidence covers the service date?}
J -->|Outdated| F
J -->|Yes| E[Resolve plan and provider route]
D -->|Missing or conflicting| F[Hold and request coverage history]
F --> G[Benefits compares dated response with patient record]
G -->|Verified| H[Return for eligibility recheck]
G -->|Unresolved| I[Keep hold and document missing evidence]
```
