# Provider roster correction

```mermaid
flowchart TD
A[Provider missing on service date] --> B[Refer to Benefits]
B --> C[Obtain dated roster response. For a local claim, enter or import up to three distinct periods]
C --> CA{Verified roster covers group and service date?}
CA -->|No| F
CA -->|Yes| ROLE{Provider roles in the correct claim or service scope?}
ROLE -->|No| STOP[Verify submission and request source correction before comparing roles]
ROLE -->|Yes| CB[Compare billing and each required clinician separately]
CB --> CC[Use line rendering override only for that line. Check attending for facility]
CC --> D[Compare role and effective participation]
D --> RANGE{Managed service range with a configured roster?}
RANGE -->|No| E{Active entries?}
RANGE -->|Yes| DAYS[Check each role over the full range. Allow adjacent active periods]
DAYS -->|Gap, overlap, inactive or stale| F
DAYS -->|Every day covered| SIGN
E -->|Missing inactive or conflicting| F[Document gap and request correction]
F -->|Local claim| C
F -->|Managed task| M[Benefits obtains corrected source outside the app]
M --> R[Admin activates a new scoped roster revision]
R --> RECHECK[Recheck original 837 and every line under the new revision]
RECHECK --> HISTORY[Benefits can inspect prior dated requests for the same assigned claim]
HISTORY --> CA
E -->|Managed matches| SIGN{Benefits confirms all dated roles?}
SIGN -->|Clarification| F
SIGN -->|Confirmed| AUDIT[Link employee decision to roster and claim revision]
AUDIT --> VERIFIED{One Benefits sign-off matches the archived claim and dated findings?}
VERIFIED -->|No| INVESTIGATE[Operations reconciles the audit record. Withhold rates and assisted actions]
INVESTIGATE -->|Recheck sign-off| VERIFIED
VERIFIED -->|Yes| PRICE[Queue Pricing separately with payment held]
PRICE -->|Service range| HOLD[Pricing checks dated rates. Keep comparison and payment blocked]
E -->|Local claim match| G[Confirm finding and sign return]
G --> H[Claims Review receives finding with payment held]
H --> I[Claims reviewer rechecks provider against dated evidence]
I -->|New question and explicit referral| NEW[Benefits obtains new dates. Prior match stays in history]
NEW -->|Already reviewed periods| NEW
NEW -->|Distinct response| C
DEMO[Demo only, manual or assisted] --> SNAP[Compare sample roster with submitted provider roles and service date]
SNAP -->|Reject or stale| RETAIN[Keep sample hold and request a new response]
SNAP -->|Confirm matching response| RESUME[Resume Demo pricing only]
```
