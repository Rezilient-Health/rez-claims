# Partner certification

```mermaid
flowchart TD
COPY[Copy a template without identifiers, alias, issuers or deadlines] --> GUIDE[Admin checks the guide for selected transactions and saves a separate Test draft]
GUIDE --> A
A[Admin selects the saved Test profile and direction] --> REV{Revision and audit history verified?}
REV -->|No| STOP[Withhold history. Operations verifies the original records]
REV -->|Yes| P[Check IDs, routes, acknowledgment issuers, windows and release timing]
P --> SOURCE{Selected test file readable and within limits?}
SOURCE -->|Pending or invalid| WAIT[Withhold example results. Wait or choose another file]
WAIT --> SOURCE
SOURCE -->|Yes| X[Inspect test segments and compare draft identifiers and required fields]
X --> Envelope{Envelope counts and controls match?}
Envelope -->|No| Raw[Review original segments without inferred links. Request corrected test file]
Raw --> X
Envelope -->|Yes| Field[Step through matching segments. Select claim and jump to the original service field or companion line. Check empty and omitted positions]
Field --> Group{835 claim count, payment traces and payees match the test grouping?}
Group -->|Missing or conflicting| Hold[Finance and Integrations verify grouping before proceeding]
Hold --> P
Group -->|Matched or inbound 837| Y{Separate transport for expected replies?}
Y -->|Yes| Z[Flag reply transport for confirmation with partner]
Z --> B
Y -->|No| B[Confirm enrollment contacts guide paired files test date and criteria]
Legacy -->|No| COMPARE[Compare owners, guide, pair and criteria by direction on the current revision]
COMPARE --> DATE{Agreed test date reached?}
DATE -->|No| WAITDATE[Wait for the date or record a revised plan]
WAITDATE --> B
DATE -->|Yes| S[Choose scenario and compare evidence with the agreed criteria]
S --> ID{New result ID separate from plan sources and correction records across directions and revisions?}
ID -->|Yes| Pair{Passing correction test?}
Pair -->|No| C
Pair -->|Yes| Separate{Distinct original and corrected claim or trace IDs separate from the result?}
Separate -->|No| Fix
Separate -->|Yes| C[Record dated result and unique reference for each case]
ID -->|No| Fix[Request independent evidence and keep the current result unchanged]
Fix --> S
B --> PROOF{Plan sources independent of recorded results and replies?}
PROOF -->|No| FRESH[Admin obtains distinct source references before saving]
FRESH --> B
PROOF -->|Yes| Legacy{Current plan contains reused evidence?}
Legacy -->|Yes| Reset[Retain history and require a new plan]
Reset --> B
C --> CURRENT[Compare latest dated evidence for each case in this plan]
CURRENT --> LegacyPair{Older correction pass missing the pair?}
LegacyPair -->|Yes| Retain[Keep the prior reply in history. Retest the correction and request a fresh reply]
Retain --> S
LegacyPair -->|No| D{All seven cases passed?}
D -->|No| E[Review failed cases or written decline and choose the retest scenario]
E --> S
D -->|Yes| Reply{Written response ID independent of sources, records and prior results?}
Reply -->|No| Request[Obtain a separate written response reference]
Request --> Reply
Reply -->|Yes| F[Admin records separate written response for this direction]
F -->|Declined| E
F -->|Accepted| OPEN{Configuration questions still open?}
OPEN -->|Yes| GAP[Show outstanding sections beside written reply. Recheck changed settings]
GAP --> B
OPEN -->|No| G[Preserve test evidence only. Epic posting and live release remain gated]
G -->|Explicit retest resets written status| S
G -->|Correct profile| SAVE[Admin saves a new version. Keep earlier evidence on its original revision]
SAVE --> A
G -->|New settings revision or test plan| B
C -->|Settings changed| H[Keep previous results as history. Start a new plan for the current revision]
H --> B
```

Use separate records for inbound 837P, inbound 837I and outbound 835. Confirm the observed outcome against the criteria for acceptance, rejection, missing file, duplicate, correction, pickup and replay. Changing the scenario clears the previous result, reference, date and confirmation. A passing rejection test means the expected rejection occurred. Record written replies internally. External contacts have no workspace access.

A saved plan pins the current settings revision, including revision zero for the untouched local defaults. Any settings save requires a new plan for each affected test stream, even when the values are identical. The settings record has a single revision across directions. Preserve earlier results and written replies in history. Entries without a settings revision are historical evidence only. No test result authorizes partner traffic.

Plan references can support multiple directions. Keep the enrollment, contact, owner, guide, paired sample, criteria and correction record IDs separate from each test result and written reply. Earlier conflicts stay visible in history. Record a new plan and repeat the affected tests with independent evidence.
