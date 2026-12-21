# Queue ownership and service clocks

```mermaid
flowchart TD
X[Check expected feed or operational alert] --> A[Bind employer case and dated calendar] --> B{Authorized primary or backup?}
B -->|No| C[Deny access]
B -->|Yes| D[Replay confirmed history]
D --> E{Service status}
E -->|Due soon| F[Remind primary]
E -->|Overdue| G[Flag backup]
E -->|Calendar missing| H[Obtain dated shifts]
E -->|Closed| I[Read history only]
F --> J[Primary reviews evidence]
G --> J
E -->|Open or suspended| J
J --> K{Confirmed action}
K -->|Acknowledge| L[Accept assignment]
K -->|Transfer| M[Swap owner and backup. Keep time]
K -->|Wait| N[Apply external wait policy]
K -->|Resume| O[Continue remaining time]
K -->|Close| P[Require acknowledgment and verified recovery]
L --> R{Scope and source still current?}
M --> R
N --> R
O --> R
P --> R
R -->|No| C
R -->|Yes| Q[Record employee and evidence]
Q -->|Save response received| D
Q -->|Response lost| S[Refresh history before another decision]
S --> D
```

Internal pilot only. The primary role confirms each change manually. A backup can inspect the case but needs a recorded transfer and fresh acknowledgment before handling it. Closing the service item cannot resolve the underlying claim or move funds. Notification targets are read-only. Production roles, calendars, deadlines, suspension rules and escalation contacts require approval.
