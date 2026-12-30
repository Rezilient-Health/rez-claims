# Enrollment and patient identity

```mermaid
flowchart TD
ORG[Integration opens organization onboarding] --> REGISTER{Employer group already registered?}
REGISTER -->|No| REG[Confirm synthetic issuer and roster before registration]
REG --> A
REGISTER -->|Yes| RESUME[Resume saved employer history and inspect dated routes]
RESUME -->|Add site| A
RESUME -->|Existing route| PROVISION
A --> PROVISION{Assigned connection for this employer group?}
PROVISION -->|No| WAIT[Integration requests provisioning. Keep payment on hold]
WAIT -->|Refresh assignment| PROVISION
PROVISION -->|Yes| CONNECT[Integration checks the funding reference and tests the assigned sandbox connection]
CONNECT -->|Failed| WAIT
CONNECT -->|Passed| VERIFYBANK[Finance checks payer and provider destination then confirms setup]
VERIFYBANK -->|Mismatch| WAIT
VERIFYBANK -->|Verified| ACTIVATE[Integration selects the account for new reservations]
ACTIVATE --> RETURN[Eligible approved claims return to Finance for balance and payment approval]
A[Admin registers employer and dated plan route] --> K{Compare claim types?}
K -->|Off| MATCH{Existing coverage for this patient and group on these dates?}
K -->|Yes| L[Admin confirms network and forms for current group revision]
L --> MATCH
MATCH -->|Yes| REVIEW[Keep prior coverage and verify dates with Benefits even if ID casing differs]
MATCH -->|No| B[Record dated coverage for the patient]
B --> HISTORY{Patient directory or history changed during review?}
HISTORY -->|Visit, source, claim status or enrollment changed| REFRESH[Clear stale details and refresh the selected claim]
REFRESH --> IDENTITY[Check individual ID and dated enrollment together]
HISTORY -->|Unchanged| IDENTITY
B --> SITE{Admin checks a required claim type at this site?}
SITE -->|Yes| DATES{One continuous site, form, network, contract, schedule and funding assignment from first through last service?}
DATES -->|No| GAP[Show dated financial changes even when comparison is off. Admin checks each period with Finance]
DATES -->|Yes| READY[Assignments only. Benefits verifies roster and Finance verifies rates. Keep payment and processing disabled]
B --> RECORD{One plan on a recorded claim?}
RECORD -->|Yes| TERMS{Continuous site and same terms between service dates?}
TERMS -->|No| GAP
TERMS -->|Yes| BASE
RECORD -->|No| BENEFITS[Benefits checks enrollment before funding]
SITE -->|No| BASE[Report group or site setup only]
C[Identify the patient from the 837] --> MIXED{Known mixed submission?}
MIXED -->|Yes| VERIFY[Check receipt size and every saved visit against its original segment]
VERIFY --> COMPLETE{Every expected visit linked to this patient?}
COMPLETE -->|No| STOP
COMPLETE -->|Yes| CHECK
MIXED -->|No| CHECK{Encounter and individual evidence agree?}
CHECK -->|No| STOP[Withhold the identity link and verify original receipt]
CHECK -->|Yes| PREVIEW{Mixed routing preview?}
PREVIEW -->|No| D{Unique enrollment on service date?}
PREVIEW -->|Yes| TOKEN{Archived patient token matches one person on the dated roster?}
TOKEN -->|No| F
TOKEN -->|Yes| D
IDENTITY --> CHECK
D -->|Yes| AUDIT{Mixed receipt employer history verified?}
AUDIT -->|Group audit conflict| WITHHOLD[Admin checks all patients linked to that group. Continue unrelated claims]
AUDIT -->|Unattributed event or invalid history| ALL[Admin checks the directory before any coverage comparison]
AUDIT -->|Verified| M{One dated check per submitted service line?}
M -->|No| N[Review original evidence manually and withhold assisted referral]
M -->|Yes| J{Roster evidence covers the service date?}
J -->|Outdated| R[Route outdated mixed receipts to Benefits and show cutoff by service line]
R --> COMPOUND{Provider also unmatched?}
COMPOUND -->|Yes| MANUAL[Show dated coverage and provider lines. Require manual review and preserve holds]
COMPOUND -->|No| S[Benefits obtains an updated eligibility roster]
MANUAL --> S
S -->|Dated evidence available| G
S -->|Still missing| I
J -->|Unavailable| MISSING[Operations verifies the registered roster version]
J -->|Failed check| F
J -->|Yes| E[Resolve plan and provider route]
E -->|Site missing or changed| LOCATION[Claims Review checks the encounter and confirms the dated site]
LOCATION -->|Confirmed| T
E --> T{Unique route for this system and location?}
T -->|No| U[Pricing verifies the site and contract for this claim]
T -->|Yes| MODE{Scoped component comparison enabled?}
MODE -->|No| V[Compare the dated schedule for this claim]
MODE -->|Yes| FAMILY{Archived payer and subscriber match the assigned claim and patient?}
FAMILY -->|No| ASSIGN[Operations verifies assignment against the original receipt]
FAMILY -->|Yes| ENGAGED{Dated enrollment, engagement and dependent evidence verified?}
ENGAGED -->|No| F
ENGAGED -->|Yes| SERVICE{Provider roles and service components in scope?}
SERVICE -->|Unverified| F
SERVICE -->|Excluded| CORRECT[Claims Review requests source correction. Preserve the original and hold payment]
SERVICE -->|Included| V
U -->|Corrected assignment| E
D -->|No enrollment on date| BOUNDS[Show the closest prior end and next start or no enrollment for this patient]
D -->|Overlapping| COUNT[Show how many enrollments cover the line without selecting a plan]
BOUNDS --> F[Benefits opens the affected claim in Mixed-file holds and checks coverage]
COUNT --> F
F --> G[Benefits compares dated response with patient record]
G -->|Verified| H[Return for eligibility recheck]
G -->|Unresolved| I[Keep hold and document missing evidence]
```
