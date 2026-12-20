# Duplicate investigation

```mermaid
flowchart TD
A[Compare submission and prior receipt] --> B{Exact duplicate?}
B -->|Yes| C[Reject duplicate and preserve original]
B -->|No| D{Similar encounter?}
D -->|No| E[Continue review]
D -->|Yes| F[Compare original service lines and visit evidence]
F -->|Distinct visit confirmed| E
F -->|Same visit| C
F -->|Unclear| G[Hold for specialist evidence]
```
