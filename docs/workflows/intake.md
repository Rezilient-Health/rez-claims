# 837 intake and validation

```mermaid
flowchart TD
A[Receive 837 from FinThrive] --> B[Archive original and verify receipt]
B --> C{Valid interchange and controls?}
C -->|No| D[Quarantine and record rejection]
D --> E[Correct source and submit a new linked file]
C -->|Yes| F[Parse claims and issue intake responses]
F --> G[Check duplicates and identity]
G --> H[Queue accepted claims]
H -->|Processing error| I[Retry with the same receipt]
I --> H
```
