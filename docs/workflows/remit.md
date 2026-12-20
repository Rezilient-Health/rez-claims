# 835 delivery and response

```mermaid
flowchart TD
A[Agreed payment milestone] --> B[Validate and balance 835]
B --> C[Rezilient places 835 in outbound S3]
C --> D[FinThrive pickup]
D --> E{Response matches?}
E -->|Accepted| F[Record acknowledgment]
E -->|Unmatched or rejected| G[Review TA1 or 999 and preserve original]
G --> H[Verify corrected response before reconciliation]
H --> F
```
