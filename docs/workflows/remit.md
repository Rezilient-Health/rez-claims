# 835 delivery and response

```mermaid
flowchart TD
A[Agreed payment milestone] --> B{Trace, payee, claims and services balance?}
B -->|No| I[Finance checks source evidence and liability revision]
I --> B
B -->|Yes| P{Every service matches the approved payment allocation and revision?}
P -->|Copay moved or service corrected| Copay[Benefits checks the payee, form, claim control and dated service against the approved revision]
Copay --> B
P -->|Other mismatch| I
P -->|Yes| Mods{Ordered service modifiers agree?}
Mods -->|No| Rate[Finance pricing team reviews original service and reprices corrections]
Rate --> B
Mods -->|Yes| Readback{Generated 835 matches approved trace, controls, payee, lines and adjustments?}
Readback -->|Changed responsibility or reason| Copay
Readback -->|Other mismatch| I
Readback -->|Yes| Totals{Distinct claims, controls and lines with positive paid services and independent cent totals at each level?}
Totals -->|No| I
Totals -->|Yes| J{Release authorized for this route?}
J -->|No| K[Retain test evidence without delivery]
J -->|Yes| Proof{Finance approval, timing and any outbound copy match the archived 835?}
Proof -->|Missing or disputed| O
Proof -->|Verified or first release| History{Every recorded delivery has a verified control or trace receipt?}
History -->|No| Restore[Hold publication across the route. Finance restores missing approval evidence and verifies prior pickup]
Restore --> Proof
History -->|Yes| N{Payment trace and interchange control still paired across both indexes?}
N -->|New pair| Pending{Same pending 835 and any required exchange retry authorized?}
Pending -->|No| Hold[Operations checks queued document and retry history before another attempt]
Pending -->|Yes| C[Rezilient places 835 in outbound S3]
N -->|Existing release| Retry{Digest and one worker publication match this route without employee attribution?}
Retry -->|Yes| L
Retry -->|No| Inspect
N -->|Conflicting pair| O[Finance checks archived approval and holds delivery]
C --> Confirm{Current document, approval and transport digest still agree?}
Confirm -->|No| Inspect[Withhold confirmation. Operations checks existing bytes before recovery]
Inspect --> Hold
Confirm -->|Yes| Clock[Record release and reply deadline against verified file]
Clock --> D{Separate pickup evidence matches file, digest and trace?}
D -->|Missing or late| L[Operations checks the original delivery without resending]
L --> D
D -->|Yes| E{Response matches?}
E -->|Missing| M[Track reply deadline and follow up]
M --> E
E -->|Accepted| F[Record acknowledgment]
E -->|Unmatched| U[Verify exchange evidence and keep the response clock running]
U --> E
E -->|Rejected| G[Review TA1 or 999 and preserve original]
AUDIT -->|Yes| H[Retain rejection and route corrections for fresh authorization]
H --> J
F --> Posting[Check independent Epic posting evidence]
G --> AUDIT{Can Operations verify the request, reply and signed rejection history?}
AUDIT -->|No| PAUSE[Hold correction until Operations restores the exchange evidence]
PAUSE --> AUDIT
Readback -->|Service discrepancy| DETAIL{Which service evidence failed?}
DETAIL -->|Segment or format| OPSFIX[Operations checks the source service and response format]
DETAIL -->|Date, units, modifiers, charges or adjustment| PRICEFIX[Pricing compares the affected line and records the correction or outstanding request]
DETAIL -->|Settlement| I
OPSFIX -->|Verified correction| B
PRICEFIX -->|Verified correction| B
```
