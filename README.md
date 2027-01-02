# rez-claims

**January 1 · Phase 11** · [Pilot and recovery](docs/PHASE_11.md) covers expandable enrollment, assisted and manual checks, rollback and support decisions. Eligibility mapping and pilot acceptance remain open.

Phase 10 [#505](https://github.com/Rezilient-Health/rez-claims/pull/505) and [#506](https://github.com/Rezilient-Health/rez-claims/pull/506) merged. [Main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/53240595920) passed after the mobile report selector fix.

**January 1 · Phase 10 · Local validation** · [Reporting, deadlines and audit](docs/PHASE_10.md) covers group and period filters, daily CSV and PDF evidence, high-dollar inbox rules and payment timing. Finance and Operations still need to approve report definitions, recipients, calendars and deadlines. Verify the merge on main before the Phase 11 pilot exercises.

[Phase 9 #504](https://github.com/Rezilient-Health/rez-claims/pull/504) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/53215643412). [Reconciliation, corrections and appeals](docs/PHASE_09.md) covers the original 837, prior payment, dispute decisions and separate HB and PB posting evidence. WakeMed import and Cash Management evidence, adjustment authority and workflow approvals remain open.

[Finance settings #503](https://github.com/Rezilient-Health/rez-claims/pull/503) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/53206771917). The existing [transfer hold](docs/PAYMENT_REHEARSAL.md#rejected-stripe-sandbox-transfer) still requires the original rejection log.

**December 31 · RP-1804 · Phase 8 · internal validation**

The [communications walkthrough](docs/CORRESPONDENCE.md) covers employer setup, secure manual follow-up and isolated test messages. External delivery stays disabled. See the [Phase 8 evidence and remaining decisions](docs/PHASE_08.md) and [workflow index](docs/WORKFLOW_INDEX.md).

**December 30 · RP-1890 · Employer funding · in progress**

[Claim disposition #495](https://github.com/Rezilient-Health/rez-claims/pull/495) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52880661685) at `17a0a61e`. The [Finance walkthrough](docs/PAYMENT_REHEARSAL.md#wakemed-sandbox-funding) covers payer-specific balances, automatic request creation on balance checks and explicit sandbox funding confirmation. Funding cannot authorize a payment. Grouped payment release and external approvals remain open.

**December 30 · RP-1726, RP-1727 and RP-1746 · Claim disposition · awaiting_review**

[Contract comparison #494](https://github.com/Rezilient-Health/rez-claims/pull/494) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52867541127) at `936a27b2`. Review checks show the next response owner and plan evidence. The [disposition guide](docs/workflows/claim-disposition.md) separates intake rejection, held claims, zero payments and reviewed exclusions. [Synthetic drafts](docs/REMITTANCE_REVIEW.md#review-an-x221a1-disposition-draft) cannot issue payments or publish files. Integration needs partner confirmation. Policy, legal and workflow approvals remain open. Employer funding follows.

**December 30 · RP-1736 · Contract pricing and benefits · awaiting_review**

[Component routing #493](https://github.com/Rezilient-Health/rez-claims/pull/493) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52858695211) at `77323756`. The [contract comparison](docs/SCHEDULE_PROCESSING.md#contract-comparison-in-the-test-worker) checks reviewed terms against archived services and preserves prior payments. Finance and Benefits need to confirm methods and plan inputs. Pricing diagram approval is pending. Claims investigation and response coding follow.

**December 30 · RP-1735 and RP-1733 · Employer and component routing · awaiting_review**

[WakeMed scenarios #492](https://github.com/Rezilient-Health/rez-claims/pull/492) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52848892826) at `76997f60`. The [test worker comparison](docs/COMPONENT_ROUTING.md) checks employer assignments, dated membership, engagement and individual service components. Data and Benefits still need to confirm history and engagement definitions. The updated enrollment diagram awaits approval. Contract pricing follows this comparison.

**December 30 · RP-1754 · WakeMed acceptance inventory · awaiting_review**

[Employee access #491](https://github.com/Rezilient-Health/rez-claims/pull/491) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52838479797) at `89acf6c0`. The [acceptance checks](docs/WAKEMED_ACCEPTANCE.md) cover nine worksheet scenarios and mixed wrong-payer files. Partner validation, approved amounts and response authority remain open. Employer and component routing follow this inventory.

**December 30 · RP-1744 · Employee access · awaiting_review**

[Previous delivery #490](https://github.com/Rezilient-Health/rez-claims/pull/490) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52823390410) at `60347119`. The [employee connector](docs/EMPLOYEE_ACCESS.md#january-48-employee-connector-checklist) on `work/rp-1744-employee-oidc` is disabled by default. Offline checks cover assigned access, denial, revocation and sign-out. Security and the tenant administrator need to confirm the registration and test assignments for January 4–8. The [review workflow](docs/workflows/review.md) requires revision-specific sign-off. Next delivery covers WakeMed scenarios and independent expected results. Live activation remains blocked.

[Claims workflow PDF](docs/references/wakemed-claims-workflow.pdf) · [Interactive WakeMed walkthrough and workflows](docs/references/wakemed-claims-workflow.html) · [Catalog PDF](docs/references/claims-workflow-catalog.pdf) · [Confluence](https://rezilient.atlassian.net/wiki/spaces/Integratio/pages/251428865)

Download the HTML and open it in a browser to explore handoffs, fee calculations and proposed ownership. Export the full guide or the current section as a PDF.

[Scenario inventory](docs/SCENARIO_INVENTORY.md) · 1.2 local coverage includes synthetic comparisons and manual alternatives. Approval remains open.

[Detailed work items by lane](docs/SCOPE_LANES.md)

[Build order and Jira coverage](docs/BUILD_GOAL.md) · Plan comparison checks passed on main. Production publication stays disabled.

**Acceptance gap review · Partner decisions open** · [Current scope](docs/SCOPE_REVIEW.md) · [Open risk register](docs/RISK_REGISTER.md)

[Platform readiness and acceptance evidence](docs/PLATFORM_READINESS.md) · [Access gates](docs/EMPLOYEE_ACCESS.md) · [Schedule controls](docs/SCHEDULE_PROCESSING.md) · [837 coverage](docs/SUBMISSION_COVERAGE.md) · [Scenario instructions](docs/GUIDED_ASSISTANCE.md) · [Review queue](http://127.0.0.1:4311/review) · [Local claims](http://127.0.0.1:4311/runs) · [File intake](http://127.0.0.1:4311/operations/intake) · [Demo](http://127.0.0.1:4311/demo) · [Workflow and limits](docs/REVIEW_PREVIEW.md)

Rezilient Health’s planned WakeMed claims platform: receive 837 claims, validate and price them against one contracted fee schedule, route exceptions for human review, return 835 remittances, and track manually approved employer-funded payments.

**Local claims and Demo are available. Human gates remain open for all 24 work packages.**

[Operations](http://127.0.0.1:4311/operations) · [Operations walkthrough](docs/OPERATIONS_WORKSPACE.md) · [Partner exchange draft](docs/EDI_EXCHANGE_DRAFT.md) · [Connector and role map](docs/CONNECTOR_MAP.md) · [Connection and bank roadmap](docs/INTEGRATIONS.md) · [Local verification and 14 partner scenarios](docs/LOCAL_EVIDENCE.md) · [Operations runbook](docs/OPERATIONS.md) · [S3 readiness](docs/S3_READINESS.md)

| Previous item | Current item / status | Next action | Next implementation item |
| --- | --- | --- | --- |
| Payment integrations and team views · #482 | RP-1750 · [Payer routing](docs/workflows/funding.md) awaiting review | Verify missing mappings stay with Integration and active routes return to Finance. | Validate role grants and authorized evidence. Release remains on hold. |

[Claims home](https://rezilient.atlassian.net/wiki/spaces/Integratio/pages/251428865) · [Daily integration updates](https://rezilient.atlassian.net/wiki/spaces/Integratio/pages/251363329) · [Jira epic](https://rezilient.atlassian.net/browse/RP-1718) · [Synthetic remittance review](docs/REMITTANCE_REVIEW.md) · [Local readiness review](docs/READINESS.md) · [Current handoff](docs/STATUS.md) · [Phase plan and checklists](docs/PHASES.md) · [Full build specification](docs/CLAIMS_BUILD_HANDOFF.md) · [Open decisions](docs/DECISIONS.md)

[Plan-rule review and scenario gaps](docs/PLAN_RULES.md) covers internal ownership, external confirmation and the synthetic zero-payment drill.

[AI assistance](docs/CLAIMS_AUTOMATION.md#work-through-an-escalation) appears in Claim actions for supported exceptions in Operations. Choose **Use manual workflow** for a manual review. Demo keeps its own switch. Choose **Escalate with AI** or **Investigate with AI** to open the evidence. Select **Show evidence**, check the review box and choose **Confirm review and continue**. Use **Review confirmed** to revisit evidence at the decision step. Local Claims records confirmation and decline in **Audit trail → Export review confirmations** beside the claim ID. Sending a referral or saving a note requires a separate confirmation. Recorded guides are prepared offline. The [decision framework](docs/CLAIMS_ORCHESTRATION.md) selects relevant evidence for the current role. The [optional AI lab in Operations → Tests](docs/CLAIMS_AUTOMATION.md#optional-model-analysis) uses shared, provider-independent instructions for fictional examples. Claim decisions and payment release remain human-controlled.

Try the [payment authorization test](http://127.0.0.1:4311/operations?tab=Payments) without a subscription. The default $1 rehearsal uses a local bank. [Stripe Connect sandbox setup](docs/PAYMENT_REHEARSAL.md) is optional. Finance can separately rehearse [direct merchant charges](docs/PAYMENT_REHEARSAL.md#direct-merchant-test-in-operations) with a guided bank setup. Both connectors default to off.

On a phone, use the section picker under **Operations**. Queue and payment rows show labeled fields. In **Demo**, open **View steps** to see the full claim sequence.

The [Review dashboard](http://127.0.0.1:4311/) opens on **Pipeline**. Choose a status to see matching claims and the team responsible for each next step. Switch to **Activity** for recent events or open the [Review queue](http://127.0.0.1:4311/review). Use **Filter by Team** beside the employer filter to see each team’s queue. Each claim shows its current tasks and responsible teams. See [role handoffs](docs/OPERATIONS_WORKSPACE.md#role-handoffs) for simultaneous bank and remittance work. In Demo, the AI switch stays visible when restarting. Guidance follows the new run.

The main **Review queue** opens the same submissions as **Operations → Claims**. Select a claim for its next action and payment progress. Expand **Claims identity** for the stable synthetic person ID. See [private schedule review](docs/OPERATIONS_WORKSPACE.md#proposed-schedule-review) for proposed workbook review. The [Demo queue](http://127.0.0.1:4311/demo/queue) keeps its separate presentation history.

In **Operations**, open [Reference data](http://127.0.0.1:4311/operations?tab=Reference%20data), [Payments](http://127.0.0.1:4311/operations?tab=Payments), [Reports](http://127.0.0.1:4311/operations?tab=Reports) or [Audit](http://127.0.0.1:4311/operations?tab=Audit). The top bar role button starts a simulated employee session. Overview shows the worker heartbeat and optional intake schedule. Settings tests isolated routes with generated data.

In **Local claims → Run tools**, preview synthetic rates and rosters, start a run, assign or escalate reviews, inspect alerts and export the payment register. The [verification guide](docs/LOCAL_EVIDENCE.md) covers browser testing, recovery and a local load exercise with 1,008 claims.

Try [Local claims](docs/LOCAL_RUNS.md) with a $0 opening balance to see a funding hold, replenishment, payment, 835 review and reconciliation. The [Demo](docs/REVIEW_PREVIEW.md) uses a separate dataset.

[Automated exchange rehearsal](docs/INTEGRATIONS.md#local-api-rehearsal) · After building the workspace and starting local PostgreSQL, run `npm run test:exchange`. It tests 14 cases each over loopback HTTP and SFTP, including operator permissions, escalation, simulated payment, 835 delivery, acknowledgment, reconciliation and return. It uses temporary databases and generated files only.

[S3 demo worker and saved evidence](docs/S3_READINESS.md#integrated-test-worker) · In **Local claims**, choose an S3 demo run and expand **Exchange evidence** to download a report. The default stack operates locally. Only explicit host commands use the isolated test bucket.

[Follow scenario evidence](docs/LOCAL_EVIDENCE.md#following-a-scenario-after-intake) · [Measure review readiness](docs/OPERATIONS_WORKSPACE.md#review-readiness) · [Check registered payments](docs/OPERATIONS_WORKSPACE.md#registered-group-payments) · [Preview scoped reports](docs/OPERATIONS_WORKSPACE.md#audience-preview) · [Compare fictional benefits](docs/OPERATIONS_WORKSPACE.md#fictional-benefit-comparison) · [Test proposed rates privately](docs/OPERATIONS_WORKSPACE.md#private-rate-simulator) · [Set up synthetic employers](docs/OPERATIONS_WORKSPACE.md#synthetic-employers) · [Compare synthetic routes](docs/OPERATIONS_WORKSPACE.md#compare-routing-without-changing-the-run) · [Employer groups, identity, benefits and reporting test plan](docs/EMPLOYER_SCENARIOS.md)

## Planned solution

FinThrive drops the 837 in S3 for Rezilient. Rezilient prices the claim against the applicable fee schedule and manages payment on WakeMed’s behalf. WakeMed funds the account. The bank pays the verified provider or facility. Rezilient sends the 835 through S3 to FinThrive. The [Demo](http://127.0.0.1:4311/demo/flow?claim=WM-10472) illustrates both routes with fictional payees, sample amounts and simulated transfers.

[How the fee schedule works and what can be automated](docs/CLAIMS_AUTOMATION.md)

[Workflow index and tests](docs/WORKFLOW_INDEX.md) · [837 intake to 835 delivery](docs/workflows/claim-disposition.md) · [Workflow diagrams](http://127.0.0.1:4311/operations?tab=Settings&section=workflows) · [Approved workflows](http://127.0.0.1:4311/operations?tab=Settings&section=workflows&status=approved) · [Plan manager](docs/PLAN_MANAGER.md)

Every claims workflow needs a supporting diagram. The [catalog](docs/workflows/catalog.json) maps actions to the diagrams displayed in Settings. Only a recorded approval for the current revision qualifies for the approved view. See [diagram maintenance](agent-ref.md#workflow-diagrams).

Open the downloaded WakeMed walkthrough in a browser. Use **Explore workflows** or the related buttons in each section to see its owners, decision, outcomes and evidence. Expand the steps to follow individual branches. Export PDF prints the original nine-page guide, the current section, an open workflow, all workflows or the combined guide. In Settings, the complete technical diagram and SVG download are available below the guide.

Keep a corresponding entry in [workflow guides](docs/workflows/guides.json) for every diagram. The revision covers the summary, diagram and action mapping. Edit the walkthrough in `scripts/workflow-guide/walkthrough.template`. With dependencies and Playwright Chromium installed, run `node scripts/workflow-guide/export.mjs` from the repository root to refresh the interactive walkthrough and catalog PDF in `docs/references`. Verify the footer and one landscape page per workflow before sharing.

Local file intake now archives synthetic files and stores receipts in PostgreSQL. Ordinary intake stops at receipt storage. [Local claims](docs/LOCAL_RUNS.md) runs 14 generated cases through the worker and database, with manual review and simulated payments. This diagram shows the planned launch flow. Payment and remittance timing remain open.

```mermaid
flowchart TB
    IN["FinThrive → inbound S3<br/>837P / 837I"]
    OUT["Outbound S3 → FinThrive<br/>999 / TA1 / 277CA / 835"]
    subgraph CLAIMS["rez-claims — planned launch flow"]
        subgraph WORKER["Worker — TypeScript pipeline and schedulers"]
            GATE["S1 · EDI gateway<br/>Poll, receipt, archive and verify SHA-256"]
            PARSE["X12 parse, validate and canonical mapping"]
            ACK["999 / TA1 technical acknowledgment"]
            PERSON["Provisional claims identity<br/>Organization and MPI links pending"]
            INTAKE["S2 · Intake edits and duplicate checks"]
            CA["277CA claim acceptance / rejection"]
            QUEUE["Accepted claims · PostgreSQL job queue"]
            PRICE["S3 · Eligibility, provider and pricing<br/>Deterministic integer cents"]
            HOLD["Held claims · no remittance or payment"]
            RESULT["Finalized result outbox"]
            RUN["S6 · Payment run and unique TRN"]
            REMIT["835 builder and balancing gate"]
            RELEASE["835 release at agreed payment event<br/>Timing decision open"]
            PAY["Funding check and distinct human approver"]
            LEDGER["Append-only ledger<br/>Bank references, reconciliation and returns"]
            RETRY["Retry, stuck-job recovery and dead letters"]
        end
        RAW[("Immutable S3 raw archive")]
        DB[("One PostgreSQL database<br/>Claims, jobs, history, outbox and audit")]
        REF["S4 · Versioned reference data<br/>Roster, employers, providers and fee schedule"]
        AI["Optional Codex advice and cross-check<br/>Never calculates money · default off"]
        WEB["S5 · React review and payment UI"]
        API["Node HTTP API<br/>Roles, reviewer decisions and audit"]
    end
    BANK["External payment / bank confirmation<br/>Manual process at launch"]
    FUNDER["WakeMed · Employer"] -->|funds claims account| BANK
    BANK -->|claim payment| PROVIDER["Verified provider or facility payee"]
    IN --> GATE
    GATE --> RAW
    RAW --> PARSE
    PARSE --> ACK --> OUT
    PARSE -->|person token available| PERSON
    PARSE --> INTAKE
    INTAKE --> CA --> OUT
    INTAKE -->|accepted only| QUEUE
    QUEUE --> PRICE
    QUEUE -.-> RETRY
    REF --> PRICE
    PRICE -.-> AI
    AI -.-> PRICE
    PRICE -->|exception or review-all mode| HOLD
    HOLD --> WEB --> API
    API -->|approved and balanced| RESULT
    PRICE -->|all finalize gates pass| RESULT
    RESULT --> RUN
    RUN --> REMIT --> RELEASE --> OUT
    RUN --> PAY
    API -->|authorized approval| PAY
    PAY -->|funded and approved| BANK
    BANK -->|confirmed status| LEDGER
    PAY --> LEDGER
    LEDGER -.->|agreed event| RELEASE
    WORKER -.-> DB
    API -.-> DB
    REF -.-> DB
```

The exchange is the existing S3 SFTP boundary used by FinThrive. The raw archive is a separate immutable S3 location. The repository will contain three deployables (`worker`, `api`, `web`), not one deployable per logical service. Rejected intake claims do not enter pricing; invalid transaction sets are quarantined. With AI off, every claim requires human review. Held claims receive neither an 835 nor payment; zero-pay claims receive an 835 only if WakeMed agrees. Bank confirmation alone advances settlement.

Only accepted claims enter the pricing queue. Claim, payment and remittance states advance independently. Production release timing is still open. See [decisions](docs/DECISIONS.md).

## Delivery status

See the [non-Demo build and remaining partner work](docs/READINESS.md#non-demo-build). Operations runs against generated claims. The isolated S3 rehearsal exchanged test files, including simulated JSON responses. FinThrive X12 acceptance remains open.

| Phase | Scope | Packages | Estimate | Status |
| --- | --- | --- | --- | --- |
| A | Foundations | A1–A2 | 15 days | A1 awaiting review, A2 receipts and queue tested locally |
| B | 837 intake / 999 / TA1 / 277CA | B1–B5 | 25 days | Structural envelope, intake and [isolated S3 round trip](docs/S3_READINESS.md) |
| C | Reference data | C1–C2 | 15 days | Synthetic loaders awaiting review |
| D | Pricing and decisions | D1–D5 | 36 days | Eligibility and review-all safeguards tested |
| E | Manual review | E1–E2 | 10 days | Synthetic UI and role preflight tested separately |
| F | 835 remittance | F1–F3 | 18 days | Local balance and delivery tests |
| G | Payment and reconciliation | G1–G3 | 21 days | Local funding preflight and Demo Bank simulation |
| H | Production acceptance | H1–H2 | 20 days | Local recovery tests and draft runbook |

Source targets: manual test 835 around **December 23, 2026**; WakeMed testing starts **January 19, 2027**; go-live target **March 1, 2027**. The **160 person-day** estimate depends on staffing and required approvals. These are planning targets, not verified commitments.

## Repository framework

```text
apps/worker/          Pipeline and schedulers
apps/api/             Review and payment API
apps/web/             React review UI
packages/x12/         Pure parsing, validation and EDI generation
packages/contracts/   Zod schemas and DTOs
packages/domain/      Business decisions and owned ports
packages/db/          Prisma, migrations and repositories
packages/integrations/ S3, Anthropic, clock and local-folder adapters
fixtures/             Synthetic data only
scripts/              Future loaders and test-835 tooling
docs/                 Specification, phases, handoff, decisions and sources
```

File intake shows verified local deliveries and duplicate links from PostgreSQL. The review queue and Pipeline share separate synthetic storage. Pipeline follows a claim from 837 receipt through exception resolution, Demo Bank payout, 835 acknowledgment and reconciliation. Production parsing, pricing and payments remain planned.

### Open the local preview

With Docker Desktop running, run this command from the repository root and open [WakeMed claims](http://127.0.0.1:4311/) on the same computer.

```sh
docker compose --profile app up -d --build --wait
```

The home page opens **Review queue**. Find local receipts under **Demo → File intake**. Select **Demo → Pipeline → Received claims** and choose **Review 837** or **Process claim**. Use **Review 835** in Payments or Outbound after sending the remittance. [Follow the walkthrough](docs/REVIEW_PREVIEW.md) or open [Payments](http://127.0.0.1:4311/demo?view=payments) and [Outbound](http://127.0.0.1:4311/demo?view=outbound). The local worker uses synthetic files only. For live editing, stop the preview with `docker compose --profile app stop web api worker` before starting the development servers.

### Develop locally

```sh
nvm use
npm ci
npm run local:setup
npm run check
```

Then run `npm run dev:api` and `npm run dev:web` in separate terminals; open **http://127.0.0.1:4311**. See [local development](docs/LOCAL_DEVELOPMENT.md) for worker, PostgreSQL and container commands, and [S3 readiness](docs/S3_READINESS.md) for the access checks still needed.

## Working on a phase

Read [the claims implementation reference](agent-ref.md) before work. Every session must update the previous item, current item/status, next concrete step, and next item in the phase in [STATUS.md](docs/STATUS.md), with matching phase checklists and this README summary. Completed items retain evidence and dated history so another conversation can resume reliably.

Richard authorized implementation on December 16, 2026. Financial, fee schedule, denial and PHI approvals remain human-owned. All money uses integer cents, raw 837 bytes are immutable, processing is idempotent, and AI is advisory only.

## Source documents

- [Full build handoff, sections 0–18](docs/CLAIMS_BUILD_HANDOFF.md); only the agent kickoff prompt was removed.
- [Stack handoff](docs/CLAIMS_PLATFORM_STACK_HANDOFF.md) and [engineering standards snapshot](docs/reference/engineering-standards.md).
- [Original project deck](docs/reference/wakemed-solution-project-plan.pptx) · Historical record only.
- [Source provenance and authority](docs/SOURCES.md).

See the [claims and payment data model](docs/TRANSACTION_MODEL.md) for transaction history, organization attribution and report definitions.
