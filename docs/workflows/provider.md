# Provider roster correction

```mermaid
flowchart TD
A[Provider missing on service date] --> B[Refer to Benefits]
B --> C[Obtain dated roster response]
C --> D[Compare billing NPI and effective periods]
D --> E{Active entries?}
E -->|None or conflicting| F[Document gap and request correction]
F --> C
E -->|One| G[Confirm finding and sign return]
G --> H[Claims Review receives finding with payment held]
H --> I[Provider recheck required]
```
