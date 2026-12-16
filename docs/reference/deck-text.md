# Deck text reference

Extracted slide text; visual relationships remain in the source PowerPoint. Source statements are planning inputs, not verified vendor capabilities or prices.

## Slide 1

SYSTEM MAP

WakeMed claims platform architecture

Six services process claims in application code without an integration engine. A seventh read-only data service is designed for Phase 2.

01 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

837 SOURCE

FinThrive

Files arrive in S3. A local folder adapter supports development tests.

S1 EDI GATEWAY

I1–I8

Archive and validate 837 files, send 999 or TA1 and map claims.

S2 CLAIM INTAKE

C1–C4

Check duplicates and send the 277CA.

S3 PRICING AND DECISIONS

A1–A8

Check eligibility, verify providers and price each line.

RESULT OUTBOX

Final result

Only completed claims proceed.

S6 REMITTANCE & PAYMENT

O1–O5 and P1–P6

Build the 835, verify funding and record approved payments.

canonical claim

final result

RAW ARCHIVE

Store original 837 bytes, SHA-256 and receipt metadata in a locked archive.

277CA OUT

Per-claim status to submitter

S4 REFERENCE DATA

R1–R4 cover members, employers, providers, fees and codes.

S5 REVIEW UI

Reviewers decide whether to release held claims.

999 / TA1 OUT

Group status or interchange errors

835 OUT

Use the S3 exchange bucket’s outbound prefix for production and its test prefix for tests.

receipt status

PAYMENT LEDGER

Status, TRN, bank ID

EXTERNAL RAIL

ACH or check

SHARED   Immutable archive, canonical claims, retries, dead-letter table, AI decision log, audit and PHI controls

S7 CLAIMS DATA SERVICE   D1–D2   /   PHASE 2

Design only. Read-only access for member views and AI chat.

TECH  S3 SFTP exchange bucket

TECH  TypeScript x12 module, S3

TECH  TypeScript, PostgreSQL

TECH  TypeScript, PostgreSQL, Claude API

TECH  x12 module, S3, PostgreSQL

TECH  S3 archive, versioning and Object Lock

TECH  PostgreSQL

TECH  React, MUI, Node API

TECH  PostgreSQL

TECH  PostgreSQL job queue, audit tables and structured logs with opaque IDs

## Slide 2

TECH MAP / DATA FLOW

What runs each step of the claim flow

Every stage uses the same TypeScript, PostgreSQL and S3 foundation. Claude recommends and the application calculates every amount.

02 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

S3 inbound prefix

A scheduled poller reads new files.

FinThrive

837 files via the S3 SFTP exchange

Raw 837 archive

S3 versioning and Object Lock

PostgreSQL receipt

File ID, SHA-256 and metadata

TypeScript x12 module and Zod

Parse and validate the 837.

999 or TA1

S3 outbound prefix

Canonical claim intake

Check identifiers and duplicates.

277CA

S3 outbound prefix

Accepted claims

PostgreSQL job queue

Failed jobs

Retry, then use the dead-letter table.

Pricing and decisions

TypeScript calculates integer cents.

PostgreSQL reference data

Roster, providers, rates and codes

Claude API and AI decision log

Check de-identified lines only.

Held claims

A reviewer decides in the React UI.

Result outbox

Store claims that pass all checks.

Reviewer decision

Release the claim after approval.

835 builder and balance check

Block files with unequal totals.

S3 outbound prefix

FinThrive delivers the 835 to WakeMed.

Funding and human approval

Check employer funds before release.

PostgreSQL payment ledger

Record bank payments by ACH or check.

Layer

Technology

Used by

File exchange

Existing S3 SFTP exchange bucket and AWS SDK v3

I1, I6, C4, O4

Raw archive

Separate S3 archive with versioning, Object Lock and SHA-256

I2

EDI engine

TypeScript x12 module and Zod 4

I3–I7, C4, O2, O3

State and queue

PostgreSQL 16 and Prisma 7

I8, A1, O1, P5 and audit records

Pricing and rules

Deterministic TypeScript with amounts in integer cents

A2–A7

AI

@anthropic-ai/sdk and Claude Sonnet 5.5

A4 mapping, A8 cross-check and review notes

Review UI and API

React 18, Vite, MUI 5 and a Node API in TypeScript

S5, P2

Build and delivery

GitHub Actions, Docker and node:test

All services

The application calculates every amount. Claude receives de-identified claim lines only and never sets a payment.

## Slide 3

S1 EDI GATEWAY / INBOUND

837 ingestion and technical acknowledgment

Control IDs link every artifact to the original file. Only valid transaction sets enter the claim queue.

03 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

I1

Transport adapter

Poll the S3 SFTP exchange bucket’s inbound prefix. Record a receipt ID, hash and duplicate key for each object.

OUT  receipt

I2

Raw archive

Copy original bytes to a separate versioned archive with Object Lock. Never parse or modify files in the exchange bucket.

OUT  archive_ref

I3

Envelope reader

Read ISA, GS and ST control IDs, version and delimiters.

OUT  exchange meta

I4

837 parser

Parse 837P (X222A1) and 837I (X223A2) headers, diagnoses and service lines.

OUT  parsed claims

I5

X12 validation

Check control pairs, 5010 rules and the Rezilient companion guide settings for ISA15 (T/P) and SBR09 (CI).

OUT  validity + errors

I6

999 and TA1 generator

Report group and transaction status in a 999. Return a TA1 for interchange failures.

OUT  acknowledgment

I7

Canonical mapping

Map parties, member ID (2010BA NM109), service lines and their source to a typed claim.

OUT  canonical claim

I8

Job queue

Queue the claim with its receipt ID and an idempotency key so a retry cannot create a second job.

OUT  claim job

parsed 837

I9  RECEIPT AND TRACE

Track file, group, transaction and claim counts. Link control IDs to delivery and acknowledgment records.

REJECTED TRANSACTION SET

Send the appropriate 999 or TA1 and quarantine the failed set. Keep it out of the queue until correction and revalidation.

TECH  S3 poller, AWS SDK v3, PostgreSQL receipt row

TECH  S3 archive, SHA-256 via node:crypto

TECH  x12 tokenizer

TECH  x12 mappers, Zod 4

TECH  x12 module validators

TECH  x12 builders write to S3 outbound

TECH  Zod canonical claim schema, PostgreSQL

TECH  PostgreSQL claim_jobs table

TECH  PostgreSQL receipt and trace tables

## Slide 4

S2 CLAIM INTAKE / ACK

Claim acceptance and 277CA

A 999 can accept a transaction set even when individual claims fail the intake checks that determine 277CA status.

04 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

C1

Correlate 837

Keep the 837 ST/SE control numbers, BHT03, submitter and CLM01 with each claim.

OUT  submission links

C2

Front-end claim edits

Check required fields and payer ID. Compare CLM01, NPI, member ID and service dates across files for duplicates.

OUT  edit findings

C3

Acceptance decision

Record each acceptance or rejection with its status code. Queue only accepted claims.

OUT  per-claim status

C4

277CA builder

Return the overall status and the status of each claim, including reasons for rejection.

OUT  277CA to submitter

ACCEPTED CLAIM

Queue the claim for A1 with its idempotency key. Pricing starts after intake accepts the claim.

REJECTED CLAIM

Send the rejection reason in the 277CA. The submitter must correct and resubmit the claim.

INTAKE AND PAYMENT STATUS

A 277CA rejection stops processing at intake. The 835 reports final payment or denial after pricing. Claims on hold wait for review.

TECH  PostgreSQL submission links

TECH  TypeScript rules, PostgreSQL unique keys

TECH  PostgreSQL status history

TECH  x12 277CA builder writes to S3 outbound

## Slide 5

S3 CUSTOM APPLICATION

Pricing and decision pipeline

The application prices each line using the WakeMed fee schedule in effect on the service date. It records the version with the result.

05 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

A1

Queue intake

Assign a claim ID and processing status. Use the job key to prevent duplicate processing.

OUT  claim record

A2

Eligibility

Verify engagement, Raleigh location and active employer status on the service date.

R1  member and employer

A3

Provider check

Match the billing NPI to the WakeMed provider list. Hold unknown NPIs for review.

R2  WakeMed providers

A4

Pricing

Match code ranges, units, modifiers and revenue codes. Claude suggests ranges only.

R3, R4  schedule and codes

A5

Exception checks

Flag duplicates and missing rates. Apply the lesser-of rule only if the signed contract requires it.

R3  contract exceptions

A6

Disposition

Pay at the contract rate, hold for review or deny only for a reason the approved rules allow.

OUT  claim decision

A7

Adjustments

Apply CO-45 when a contractual reduction applies. Balance each line and claim to the cent.

OUT  balanced amounts

A8

Claude cross-check

Send only de-identified claim lines. Compare pricing with the 837 and log the recommendation, confidence and reason.

OUT  AI decision log

AUTO-FINALIZE

After compliance approval, finalize only when rules pass, totals balance and confidence is high.

PEND / REVIEW

Hold the 835 until a reviewer resolves the claim. In review-all mode, every claim needs approval.

RESULT AND OUTBOX

Publish final line amounts, reasons and the source trace. Record the decision in the audit log.

S4 REFERENCE DATA    R1 Members and employers    R2 WakeMed providers    R3 Versioned fee schedule    R4 Code set

TECH  PostgreSQL row locking for claim jobs

TECH  TypeScript, roster tables (R1)

TECH  TypeScript, provider table (R2)

TECH  Deterministic TypeScript, R3 fee tables. Claude suggests ranges only.

TECH  TypeScript rules

TECH  TypeScript decision rules

TECH  TypeScript, integer cents

TECH  @anthropic-ai/sdk, Claude Sonnet 5.5, Zod validation, AI log table

TECH  React review UI, Node and TypeScript API

## Slide 6

S6 REMITTANCE / OUTBOUND

835 generation and delivery

The application balances each 835 before it reaches FinThrive through the S3 exchange. It tracks acknowledgments by control ID.

06 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

INPUT CONTRACT

Final claim result

Payee, net amount and payment trace number (TRN)

O1

Outbox consumer

Read each final result once and group claims by payment run.

OUT  remittance set

O2

835 builder

Build BPR, TRN, CLP, CAS, SVC and AMT*B6. Copy CLM01 to CLP01 and use CO-45 when applicable.

OUT  835 body

O3

X12 envelope

Use 005010X221A1, unique ST/GS/ISA control numbers and verified segment counts.

OUT  835 file

O4

Delivery adapter

Write test files to the S3 test prefix and production files to the exchange bucket’s outbound prefix for FinThrive.

OUT  delivery ID

DESTINATION

FinThrive via the S3 SFTP exchange

WakeMed receives the electronic remittance advice (ERA).

O5  RESPONSE HANDLER

Match each 999 or TA1 to the control IDs and delivery record. Flag missing or mismatched responses.

BALANCING AND RECONCILIATION

Sum line payments for each claim and compare the result with CLP04. Sum claim payments across the run and reconcile to BPR02 after any provider adjustments. Block release if the totals differ.

835 RELEASE TIMING AND TEST FILES

Alex and Sam at Rezilient must agree with WakeMed on when to send the 835, either at payment initiation or after the bank confirms settlement.

For January 19 testing, the team can prepare the 835 manually. Production delivery requires a balanced file and a confirmed release rule.

TECH  PostgreSQL result outbox

TECH  x12 835 builder

TECH  x12 module, PostgreSQL control number sequences

TECH  S3 outbound prefix

TECH  PostgreSQL delivery and acknowledgment records

## Slide 7

S6 PAYMENT

Payment orchestration

Phase F prepares the remittance. Phase G requires a person to approve funds at launch, then reconciles the payment with bank records.

07 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

A8  FINAL RESULT

Use only final claims that pass review and balancing.

P1  CALCULATED RUN

Group claims by payee, calculate the net amount and assign a unique TRN.

O2 / O3  BALANCED 835

Build the 835, assign control numbers and check line, claim and payment totals.

O4 / O5  DELIVERY AND ACK

Send the 835 through S3 at the agreed event. Match each 999 or TA1 to the delivery.

REMITTANCE DESTINATION

The provider receives the ERA. The bank confirms settlement separately.

PHASE F  /  CALCULATE AND REMIT

PHASE G  /  RELEASE AND SETTLE

P2  FUNDING AND APPROVAL

Check the employer’s FBO account balance. Require a person to approve release.

P3  PAYMENT INSTRUCTION

Alex and Sam choose ACH, check or both. For ACH, include the 835 TRN in the addenda.

P4  EXTERNAL BANK

Receive bank status, settlement details and returns.

P5  PAYMENT LEDGER

Record each event by employer. Track initiation, acceptance, settlement, rejection and returns.

P6  RECONCILE

Match the bank amount and status to the run and 835 TRN. Investigate differences.

GATE F   Balanced 835 ready for release

STATE AND EXCEPTION RULES

Payable claims require an 835 and payment approval. Zero-pay claims receive only an 835 if WakeMed agrees. Claims on hold receive neither.

Only the bank can confirm settlement. Keep approval manual at launch and consider automatic approval below a defined limit after the pilot.

TECH  TypeScript, PostgreSQL

TECH  TypeScript, React approval screen

TECH  Bank or processor file, method pending

TECH  External bank

TECH  PostgreSQL ledger, integer cents

TECH  TypeScript reconciliation job

## Slide 8

PROJECT PLAN / WAKEMED MILESTONES

WakeMed testing starts January 19 ahead of a March 1 launch

The plan runs from December 16, 2026 to March 1, 2027. Prepare a manual 835 by December 23 and test the standard claim flow by January 19.

08 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

WORKSTREAM

DELIVERY SCHEDULE

Dec 16

Dec 23

Dec 30

Jan 6

Jan 13

Jan 19

Jan 26

Feb 2

Feb 9

Feb 15

Feb 22

Mar 1

A  Foundations

Framework, archive and job queue

B  837 / 999 / 277CA

Parse files, return acknowledgments, publish the Rezilient companion guide and test claims with WakeMed.

C  Reference data

Load member and provider data and apply signed rates

D  Pricing and decisions

Price standard claims, then test exceptions and Claude recommendations

E  Manual review

Build and test the review queue

F  835 remittance

Prepare a manual 835, build the generator and verify delivery

G  Payment orchestration

Check funding, approve payments and reconcile the ledger

H  Production acceptance

Pilot and runbook

Audit, PHI controls and testing

Bank / partner onboarding

Confirm FinThrive identifiers, the S3 exchange layout and bank requirements before integrated testing.

WakeMed testing covers seven patients during the weeks of January 18 and 25, with initial claims January 19–21. Use February for exception testing, payment reconciliation and the Rezilient employee pilot.

## Slide 9

PROJECT PLAN / SCOPE COMPARISON

Full platform vs. WakeMed launch scope

The original plan assumed 15 months and a peak of 7 full-time equivalents. The WakeMed pilot uses one fee schedule and manual payment approval.

09 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

The estimate assumes no patient cost-sharing. If the contract requires deductibles or out-of-pocket tracking, the team will need to revisit the scope and March 1 target.

Area

Original platform

WakeMed launch

Services

Six processing services

Six services at launch. S7, the read-only data service, is a Phase 2 design.

Job processing

Message bus and dead-letter queue

Database job queue with retries and a dead-letter table

Eligibility

Plan and benefit rules

Engaged Raleigh member with an active employer

Pricing

Network contracts and benefit plan rules

One versioned fee schedule with code ranges

Claim edits

Licensed NCCI, frequency and medical necessity edits

Duplicate checks and codes missing from the schedule

Accumulators

Deductible and out-of-pocket balances

Omit if WakeMed confirms no patient cost-sharing

Manual review

Rules route exceptions to a reviewer

Reviewers see Claude’s recommendation and make the decision

Payments

Automated EFT workflow with release controls

Check employer funds and require a human to approve release

Work packages

53 in the original plan

24 proposed for the pilot

## Slide 10

ESTIMATE / WORKLOAD

Estimated engineering effort by phase

Both plans assume AI-assisted development. For the WakeMed estimate, one month of work equals 20 person-days across the team.

10 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

Phase

Original effort (months of work)

WakeMed effort (months of work)

WakeMed effort (person-days)

A  Foundations

8.8

0.75

15

B  837 / 999 / 277CA

9.2

1.25

25

C  Reference data

9.0

0.75

15

D  Pricing and decisions

29.0

1.80

36

E  Manual review

6.0

0.50

10

F  835 remittance

6.0

0.90

18

G  Payment and reconciliation

18.0

1.05

21

H  Production acceptance

15.0

1.00

20

PROGRAM TOTAL

101.0

8.00

160

ESTIMATED ENGINEERING WORK

160 person-days across 24 work packages

DELIVERY WINDOW

Dec 16, 2026 to Mar 1, 2027

The schedule allows 50 working days per full-time contributor after four assumed days off. Delivering 160 person-days requires 3.2 full-time equivalents on average.

## Slide 11

TEAM / IMPLEMENTATION

Staffing and ownership for the WakeMed launch

The plan calls for 4.0 full-time equivalents (FTE) at peak. Project management, claims and finance support are separate.

11 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

Role

Peak FTE

Responsibilities

Primary work period

Richard, technical lead

0.5

Define service boundaries, the claims data contract and acceptance criteria. Own the first test 835 and sample claim walkthrough.

Kickoff through launch

EDI and backend engineer

1.0

Build FinThrive SFTP, 837 parsing, 999 and 277CA responses, 835 delivery and payment interfaces.

Intake through payment

Pricing and data engineer

1.0

Load dated member and provider data, implement fee schedule rules and verify Claude’s suggested code mappings.

Data setup through reconciliation

Frontend engineer

0.5

Build the review queue and show claim evidence, recommendations and reviewer actions.

Review queue and pilot

QA engineer

1.0

Create 837 and 835 test cases, independently verify amounts and test duplicate handling, retries and payment returns.

Kickoff through pilot

Jordyn, project manager

Separate

Track milestones in Asana, run weekly reviews and coordinate FinThrive and WakeMed testing.

Kickoff through launch

Jamie, claims specialist

Separate

Approve review rules and exception handling. Check expected outcomes against the contract.

Pricing and test sign-off

Alex, finance lead

Separate

Verify employer FBO funding, approve payment release and confirm ledger reconciliation.

Payment setup and launch

Five technical contributors provide up to 4.0 FTE, with 3.2 FTE needed on average. Richard is the only named technical contributor. Assign owners for EDI and backend, pricing and data, frontend and QA before committing to dates. Richard’s 0.5 FTE depends on wearables and Athena priorities.

## Slide 12

AI / IMPLEMENTATION BREAKDOWN

How coding agents and Claude support claims processing

Coding agents help engineers build the platform. During claim processing, Claude recommends actions and the application calculates all amounts.

12 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

Implementation class

Coding agent tasks

Human responsibilities

Acceptance evidence

Y  Agent led

Build adapters, claim mappings, envelopes and test fixtures from approved examples.

Define the interface and expected behavior. Review the code and verify the test results.

Sample files pass mapping and replay tests.

P  Agent assisted

Draft validation, pricing, 835 generation and bank reconciliation code.

Interpret the contract and compare each result with an independent calculation.

Line, claim and run totals balance to the cent.

N  Human owned

Prepare synthetic cases and documentation for reviewers.

Approve the fee schedule, balancing rules, PHI controls and payment release.

Named owners record approvals and sign-off.

CLAUDE DURING CLAIM PROCESSING

Claude compares each priced claim with the original 837. It suggests fee schedule ranges for ambiguous codes, recommends how to resolve exceptions and drafts rejection or review notes.

PAYMENT AND REVIEW CONTROLS

The application logs the recommendation, confidence and explanation for each call. Low confidence or a failed rule sends the claim to a reviewer. Only an authorized person can release funds at launch.

Use synthetic data for Claude testing until the team confirms BAA coverage and retention terms. In review-all mode, the application still prices and balances every claim, and a reviewer approves each one before its 835.

## Slide 13

PHASE D / RESOURCE MODEL

Pricing and decision work through February 14

The team needs to price a standard claim by January 19. The next four weeks cover exceptions, review and independent checks of payment amounts.

13 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

HUMAN TEAM

3 contributors

Pricing engineer, QA engineer and technical lead, each contributing part of their time

DELIVERY WINDOW

Dec 24 to Feb 14

Price standard claims by Jan 19, then test exceptions.

HUMAN WORKLOAD

36 person-days

1.8 months of work, compared with 29 months in the original platform estimate

PHASE D EFFORT BY MILESTONE

Estimated person-days across all three contributors

15 days

21 days

STANDARD CLAIMS

42% of Phase D effort

Check eligibility and price lines against the dated fee schedule.

EXCEPTIONS AND VALIDATION

58% of Phase D effort

Test missing rates, disputed mappings and adjustment totals.

WHEN THE APPLICATION CAN FINALIZE A CLAIM

All pricing and eligibility checks pass.

Line and claim totals balance to the cent.

Claude reports high confidence and no discrepancy.

WHAT ENGINEERS STILL OWN

Verify fee rules with the contract owner and obtain sign-off.

Calculate expected prices independently and test balancing.

Review code and confirm that exceptions reach a reviewer.

Send every unresolved claim to a reviewer with the source evidence and Claude’s recommendation when available. Hold the 835 until the reviewer decides.

In review-all mode, a reviewer approves every claim.

## Slide 14

CLAUDE API / BUILD AND RUNTIME COSTS

Estimated Claude API costs for development and launch

The build estimate covers 24 work packages. The monthly example assumes 20 priced claims for about 20 employees and one cross-check per claim.

14 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

API use

Volume

Input tokens

Output tokens

Token cost

When it applies

A–B  Foundations and intake

7 packages

35 million

3.5 million

$105

One-time build

C–D  Data and pricing

7 packages

35 million

3.5 million

$105

One-time build

E–F  Review and 835

5 packages

25 million

2.5 million

$75

One-time build

G–H  Payment and acceptance

5 packages

25 million

2.5 million

$75

One-time build

BUILD SUBTOTAL

24 packages

120 million

12 million

$360

Before reserve

Claim cross-check

20 calls

100,000

10,000

$0.30

Every priced claim

Code mapping

4 calls

20,000

2,000

$0.06

20% need a mapping

Exception review and notes

2 calls

10,000

1,000

$0.03

10% need review

MONTHLY CLAIMS TOTAL

26 calls

130,000

13,000

$0.39

20 claims per month

Reasoning tokens count as output. Set effort to low or medium and cap output to stay near 500 tokens per call. Measure actual token counts before budget approval.

ONE-TIME BUILD BUDGET WITH RESERVE

$450

The budget includes a 25% reserve for retesting. It excludes salaries, infrastructure, FinThrive charges and bank fees.

## Slide 15

CLAUDE API / ESTIMATE ASSUMPTIONS

How the $450 development budget is calculated

The estimate uses Claude Sonnet 5.5 standard API rates. It assumes uncached requests and no batch discounts.

15 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

ONE-TIME DEVELOPMENT COST

120 million input tokens

24 packages × 5 million tokens × $2 per million = $240

12 million output tokens

24 packages × 0.5 million tokens × $10 per million = $120

Each package allows for 100 coding and testing calls.

Token subtotal  $360

25% reserve for fixes and repeat tests  $90

Estimated build budget  $450

MONTHLY CLAIM PROCESSING

26 calls for 20 claims cost about $0.39

Each call uses 5,000 input tokens for claim lines, instructions and a fee schedule excerpt. The estimate allows 500 output tokens for a recommendation and explanation.

Each call costs $0.015 at standard input and output rates.

Send only the minimum necessary de-identified claim lines. Exclude names, member IDs and addresses. BAA and retention approval still apply. Ask Compliance whether the RH App’s existing Anthropic agreement covers claims use. Use synthetic data until approval.

ESTIMATED API COST RANGE FOR DEVELOPMENT

LEAN  $225

PLANNING  $450

HIGH  $900

At 50, 100 or 200 calls per package, each scenario includes a 25% reserve. Monthly claim processing is separate.

## Slide 16

KICKOFF / DECISION GATES

Decisions and sign-offs for the March 1 launch

Sam makes the go-live decision after WakeMed accepts the test results, Alex verifies funding and the team completes the employee pilot.

16 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

Window

Work in parallel

Evidence and owner

Dec 16–23

Set up the application and Jira ticket, parse test files, structure the fee schedule, prepare a manual 835 and draft the Rezilient companion guide.

Richard delivers the test 835. Jordyn follows up with FinThrive and shares the fee schedule.

Dec 24–Jan 18

Connect 837 intake, 999 and 277CA responses, versioned rates and 835 generation for a standard claim.

Richard demonstrates the full flow on sample files. Jamie approves the review rules.

Jan 19–Feb 14

Run WakeMed test claims. Verify duplicates, pricing exceptions and the review queue. Test employer funding checks.

WakeMed signs off on balanced claims and the 835. Jamie verifies how reviewers handle exceptions.

Feb 15–Mar 1

Reconcile an approved payment, complete the Rezilient employee pilot and test the operating runbook.

Alex verifies funding and reconciliation. Sam reviews pilot results and decides whether to launch.

PAYMENT, PRICING AND PARTNER DECISIONS

1. Alex, Sam and WakeMed choose ACH, check or both and set 835 timing.

2. Obtain the signed fee amendment and confirm the lesser-of rule.

3. Confirm whether patient cost-sharing requires accumulators.

4. Agree on the inpatient pricing method.

5. Confirm FinThrive’s submitter ID, ISA05 qualifier and payer ID. Publish the Rezilient companion guide.

TESTING, DATA AND STAFFING DECISIONS

6. Build a facility 835 test case for an 837I claim using 005010X221A1. Validate it with FinThrive and WakeMed and confirm zero-pay reporting.

7. Identify the source of eligibility and engagement records.

8. Approve Claude API retention terms and BAA coverage before PHI use.

9. Confirm the S3 layout, file naming, retention and whether the raw archive can use Object Lock.

10. Assign owners to the four open engineering roles.

## Slide 17

TECH STACK / FUTURE INTEGRATION

Technology stack and RH App integration

The team will build the claims platform from scratch using the RH App repository’s stack so the two can connect later without a rewrite.

17 / 17

CLAIMS PLATFORM  •  WAKEMED  •  LEAN SCOPE

Area

Choice

Runtime

Node 24.22.1, npm 11.19.0 and ESM

Language

TypeScript 5.7+ in strict mode

Database

PostgreSQL 16 and Prisma 7

Validation

Zod 4 at every service boundary

Review UI

React 18, Vite, MUI 5 and TanStack Query

AI

@anthropic-ai/sdk and Claude Sonnet 5.5

File exchange

AWS S3 with the existing SFTP exchange bucket

Delivery

Docker and GitHub Actions

Testing

node:test and PostgreSQL integration tests

Conventions

snake_case tables, UUID keys, created_at and updated_at timestamps, and amounts in integer cents

PHASE 1  /  LAUNCH

The claims platform has its own repository, service and database. It can launch independently of RH App tables, authentication and release dates.

Member, employer and provider records use external IDs without foreign keys to the RH App. A roster file supplies eligibility and engagement data. Decision 7 identifies who will supply it.

PHASE 2  /  FUTURE RH APP INTEGRATION

S7 will expose a read-only claims data contract that Zod validates. The RH App chat agent can use that contract as a read-only skill.

The signed-in member’s session determines which claims the agent can read. Model input cannot change that scope. The team will choose service-to-service authentication and map claims member IDs to RH App identities in Phase 2.

The 24 launch work packages exclude Phase 2 integration.
