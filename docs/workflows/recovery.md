# Synthetic backup and restore

Operations runs this drill on disposable data. Admins can inspect the diagram. A successful rehearsal confers no deployment or financial authority.

```mermaid
flowchart TD
A[Prepare a paused synthetic source] --> B[Record manifest and retain fingerprint separately]
B --> C{Fingerprint, dump and archive match?}
C -->|No| H[Keep stopped. Preserve originals and record failed verification]
C -->|Yes| D[Restore to a new isolated database and directory]
D --> E{All evidence required by this version present?}
E -->|No| H
E -->|Yes| F[Apply migrations only to the disposable copy]
F --> V{Version fifteen or later?}
V -->|Yes| W{Sign-out records match and revoked sessions blocked?}
W -->|No| H
W -->|Yes| G
V -->|Earlier drill| G{Version fourteen or later?}
G -->|Yes| J{Failed jobs linked and control allocation rolls back?}
J -->|No| H
J -->|Yes| K
G -->|Earlier drill| K[Verify only the declared claim and settlement evidence]
K --> L{Evidence matches?}
L -->|No| H
L -->|Yes| M{Pending synthetic remittance in scope?}
M -->|No| P[Record verified drill version and time]
M -->|Yes| N[Resume one local 835 and restart worker]
N --> O{Exactly one publication and all protected evidence unchanged?}
O -->|No| H
O -->|Yes| D1{Separate rollback drill requested?}
D1 -->|No| P
D1 -->|Yes| D2[Use a fresh synthetic case. Run prior and candidate builds in order]
D2 --> D3{Service history and expected files intact after each poll and shutdown?}
D3 -->|Yes| D5{All 14 submissions and 12 mixed claims match except the first 835 publication?}
D5 -->|No| H
D5 -->|Yes| D4{One publication audited per case?}
D4 -->|No| H
D4 -->|Yes| P
D3 -->|No| H

A1[Separate closed alert drill] --> A2[Restore both decisions and files in isolation with fresh grants]
A2 --> A3{Original calendar, service signatures, reply and match verified?}
A3 -->|No| H
A3 -->|Yes| A4{Restart preserves both closures without another 835?}
A4 -->|No| H
A4 -->|Yes| A5[Record separate alert result]
H --> Q[Investigate discrepancies before starting a fresh restore]
H --> R[Refresh the result on pilot export]
P --> R
R --> S{Sandbox access and run still current?}
S -->|No| T[Stop the download]
S -->|Yes| U{Latest recorded result verified?}
U -->|Yes| X[Include only checks covered by that version]
U -->|No| Y[Report failed, empty or unavailable without earlier checks]
```

If a release fails, stop writers and retain the prior release, database and files together. Verify schema compatibility and reconcile any outbound side effects before requesting a rollback decision. Never rerun a payment from a backup.
