# Payment authorization rehearsal

## Organization funding

Finance opens on **All organizations**. The unpaid total spans all authorized organizations. Choose an organization to see its connected funding account, policy and deposit receipt. Clear the filter to return to the full queue. Opening an individual claim resolves its own payment route regardless of the queue filter.

The sandbox host binds the payer, group, account, run and claim. A patient or a shared run cannot extend that authorization. Service-date group names and IDs help find claims. Comparison groups cannot authorize payment. A conflicting verified group stops dispatch. Claims without a known organization remain visible under **Organization unverified**. Benefits & Claims checks enrollment and Integration verifies the connection. A separate payer needs its own verified account and authorization.

## Recipient readiness and missing transfer evidence

Integration checks the configured provider account against the approved enrollment. A merchant may have payouts enabled and still lack permission to receive transfers. Operations checks the legacy transfer flag and the Accounts v2 recipient configuration, including active Stripe balance transfers, before reserving and again before submission. A disabled, closed, mismatched or unverifiable recipient blocks new transfers.

Finance uses **Check Stripe status** for an existing instruction. A missing match cannot prove failure. Keep the reservation, connected payout and 835 release on hold. Integration compares the original request time, transfer group, currency, amount and destination with Stripe request history. Check whether the provider rejected the request or the response was lost. Preserve the original approval and request history. Correcting the recipient configuration grants no retry authority. Escalate missing or conflicting evidence to the Finance owner. A new submission requires verified recovery and fresh authorization.

For rollback, disable new dispatch on the affected connection and retain the lookup route. Never reset an outstanding instruction or revert to the legacy flag alone.

## Selected Finance runs

Use an isolated local ledger or an enrolled fixture bank. The current selection is limited to one synthetic run account, one configured provider destination and a $5,000 test limit. Real approval limits, payment cadence and consolidated bank instructions remain unapproved. A payment run is a Finance review group. It does not define the inbound file, bank instruction or outbound 835 grouping.

1. Claims Review approves the claims. Finance opens **Select claims**. Select one or more eligible rows, then **Review selection**. Check the payer, destination, existing obligations, total and projected availability. Resolve held rows with the role shown. A changed claim, destination or connector requires a fresh review.
2. **Confirm reservation** holds the full amount atomically. Five $125 claims need $625. If only $500 is available, the $125 shortfall blocks reservation until funds clear. A pending request cannot cover the difference.
3. **Review release** lists the reserved items and original destination. **Authorize release** allows individual payout review. No instruction is sent by this action. An invalid approval or release history requires Finance audit review. Preserve the signed record.
4. Open each claim to initiate its own payout. If a connection changes, Integration verifies the original route. Investigate a rejection separately. For an uncertain response look up the original reference and preserve successes. Never retry the group. Verify the bank reference and amount, expected 835 and response before reconciling. Investigate a return independently.

The enrolled bank drill starts with $5,000. The five approved fixture amounts are $125, $400, $150, $250 and $150. After reservation $3,925 remains available. Settlement moves $1,075 from reserved to paid. Each fixture claim has one local 835 under each timing policy. The local receipt and acknowledgment prove neither FinThrive pickup nor Epic posting.

Run `node scripts/finance-selection.mjs`, `node scripts/finance-selection-browser.mjs` and `node scripts/finance-enrolled.mjs` with the isolated browser database and built web app. These checks use no external bank.

## WakeMed sandbox funding

Open **Finance → Check payer balance**. Verify the payer, Stripe account suffix and time of the check. Expand **Funding breakdown** to compare cleared cash with pending deposits, reservations, commitments, settlements and returns. A transfer already reflected by Stripe must never be subtracted twice.

The WakeMed sandbox target is $10,000. A balance check opens one internal request below $2,500 available or whenever an approved claim exceeds available funds. The request covers the larger of the claim shortfall and the amount needed to restore the target. A $4,000 claim against $3,800 therefore requests $6,200. At exactly $2,500 with a $125 claim, no refresh is due. A check is required to assess the balance. There is no background debit.

1. Select **Review funding request**. Check the payer and gross amount. Finance may confirm up to $10,000 per authorized sandbox request. If the request exceeds authority, escalate to Finance for review. Do not split it.
2. **Confirm test funding** submits one test-card charge. The server rechecks authority, the current request and balance. Cancel leaves the request open. Fees may reduce the net deposit.
3. If the response is lost, **Check payer balance** looks up the original funding reference. Missing or ambiguous results stay pending. Finance checks the original Stripe receipt before any recovery. Never resend based on an empty search.
4. Compare the cleared Stripe balance with reservations. Only then open the approved claim, verify the payee and review the projected balance. Reserving and authorizing payment are separate user decisions. Verify the connected payout, settlement, ledger and 835 independently.

A successful test charge can still be pending. During the payer check, reconcile the latest refresh to its original payment intent, charge and balance posting. Compare gross, fee and net amounts. Pending or disputed funding blocks release. For a partial or complete refund, verify the reduced balance and outstanding reservations. The provider balance already reflects posted refunds. Never subtract a refund twice. Retain prior observations for audit. Reconcile older deposits separately against the provider statement.

If cash falls after reservation, recheck the balance on the claim. Finance keeps the existing reservation. For example, $399 of cleared cash against a $400 reservation means a $1 shortfall. Restoring $10,000 of free cash would require $10,001, so the sandbox limit blocks funding. Verify the missing funds or escalate the limit to the funding owner. Recheck the payer and confirm the payment again after the shortage clears. A balance decrease alone cannot identify a returned deposit.

The [funding diagram](workflows/funding.md) covers requests and exceptions. This test configuration establishes no custody arrangement. Production requires documented payer authority, account segregation, bank instructions, legal review, funding limits, return handling and reconciliation sign-off. No production funding policy is enabled.

## Review a claim payment

1. In **Operations → Payments**, select the run. Compare **Available** in the run ledger with the amount awaiting reservation. A paused ledger requires verification before posting.
2. Check each approved claim and its payment and 835 status. Choose **View payment** for the outstanding amount, trace and audit trail. **Open claim** continues the individual claim workflow. **View payment batch** returns to the same run.
3. For an eligible batch, **Approve and reserve batch** sets funds aside. A separate payout action is required. If funding falls short, resolve the shortage before retrying the entire batch.
4. **Settlement review** lists exceptions and payments ready to reconcile before the statement controls. Compare the bank confirmation with the claim trace and acknowledged 835. An imported statement alone does not record settlement.
5. **Outstanding by run** shows unpaid balances across runs. **Compare funding scenarios** opens a separate local comparison. It cannot authorize payments or change the run ledger.

## Pay one synthetic claim through Stripe Connect

RP-1750 adds a separate, default-off managed route. The standard local bank, fixed connectivity exercise, merchant test and Demo do not use it. The route supports one authorized synthetic professional or facility claim per deployment. It checks the stored schedule, billing NPI, roster evidence, positive approved amount and unbound reservation. Synthetic VISIT and SITE rates demonstrate the calculation only. They do not establish contract pricing.

### Continue in claim review

Finance can open **Awaiting Finance** in Payments, search by claim ID and continue in the claim workspace. For a configured claim, the action panel checks the selected account, available funds and payout status alongside the service lines and audit trail. A temporary connection read failure retries once. A failed verification blocks payment. Only a user action can submit a payment.

The intended routing is to reuse a verified payer connection across eligible claims. Benefits must resolve missing or conflicting organization coverage for the service date before Integration considers setup. If the corrected organization already has an active connection, use it after revalidation. If the confirmed payer has no connection, Integration sets it up and Finance verifies it. Never default to the only configured payer. Provider enrollment and claim authorization remain separate checks.

The current sandbox grant binds a single claim, batch, provider, schedule and amount. It cannot authorize other claims or demonstrate cross-claim reuse. Broader routing requires a persistent payer connection independent of individual claim grants and verified coverage linkage.

### Prepare the managed workspace

1. Follow [managed employee setup](SCHEDULE_PROCESSING.md) and [registry setup](#enable-the-managed-synthetic-registry). Use an isolated copy with the original synthetic batch and archived evidence. Never attach the original Operations volume to the test deployment. Verify that the claim has no prior instruction on any copy. Keep one authoritative payment writer.
2. Provision the server secret from the approved sandbox vault through the host's secret manager. Layer `compose.operations-stripe.yaml` after the managed and payment overlays. It mounts the JSON from `CLAIMS_OPERATIONS_TEST_GRANT` as a Docker secret. Keep it out of files, logs, browser requests and shell history. Do not enable the merchant or rehearsal overlays.
3. The [grant schema](../packages/contracts/src/paymentSetup.ts) requires the workspace organization and group, trusted payer label in `payer`, batch UUID, claim UUID, schedule UUID, synthetic billing NPI, exact approved amount in cents, sandbox platform and connected account IDs, connected account test email, verified test bank ID, test key and an explicit authorization flag. The amount is a cross-check. Finance cannot edit the amount or payee in the browser. Leave authorization false until the specific test has approval. Verify available USD and manual payouts. Never supply live information.
4. Integration opens **Operations → Settings → Payment integrations**, chooses the funding run and **Stripe Connect test**, confirms the masked destination and tests access. Independent Finance verifies funding, payee and payout readiness. Integration selects the verified route. Review the same checklist manually if guidance is unavailable.

### Payer funding

Each employer group and payer has a dedicated sandbox platform account. A provider receives the transfer on a separate connected account. Integration verifies ownership outside the app before connecting. The registry pins the platform fingerprint to the organization, group and payer and locks each synthetic run to that source. It rejects conflicting assignments within this database. A second payer needs a different platform account. This test deployment supports one approved claim at a time. Separate deployments cannot enforce each other’s assignments.

Finance opens **Finance → Stripe sandbox** and uses **Check payer balance** after a restart. The claim shows the latest available balance, the approved amount and the projected balance after transfer. The local reservation does not debit Stripe. After transfer, the adapter reads the platform balance again. A failed read leaves it unverified. Only a paid connected payout confirms payment. Reopen the claim from **Payment history** to inspect transfer, payout and 835 separately.

```mermaid
flowchart TD
  A[Approved claim] --> B{Available payer funds cover claim?}
  B -->|No| C[Finance records shortfall once]
  C --> D[Await employer funds]
  D --> E[Recheck available funds]
  E --> B
  B -->|Yes| F[Reserve locally]
  F --> G[Finance confirms payout]
  G --> H[Transfer and refresh payer balance]
  H --> I[Check connected payout status]
  I --> J[Verify settlement and linked 835]
```

**Request funding** records the exact shortfall against the claim and connection in the internal Finance queue. The server rechecks available funds and rejects stale amounts and duplicate requests. No external notification, deposit or claim payment occurs. A recorded request stays in history when the balance recovers. The sandbox supports one request per approved test claim. For production, agree on employer-level bundling, the funding notice channel, account ownership, cleared-funds evidence and release policy with the banking partner. Keep the claim on hold until available funds are verified. Finance must still confirm payment.

**Fund test account** requires the optional server-approved `fundingCents` and a separate confirmation. Leave the field absent unless one funding transaction is authorized. The offline adapter simulates the deposit. The sandbox adapter uses Stripe’s [immediate-availability test card](https://docs.stripe.com/testing) and rechecks available funds after test fees. Neither changes the claim amount or credits the synthetic run ledger again. A request without a confirmed receipt stays on hold for manual reconciliation. Do not replay it. The original test balance must be used before considering additional funding.

This rehearsal does not establish custodial accounts or accept actual payer deposits. Production requires written agreement on account ownership, funding rails, segregation, reversals and approval limits. Keep dispatch disabled outside the managed sandbox.

### Recovering a sandbox funding receipt

Finance checks the original receipt up to three times after an unconfirmed submission in the open view. **Check payer balance** also performs a lookup. No receipt or multiple matches require investigation. Neither outcome permits a new deposit. A verified receipt must match the request, payer, gross amount, charge and balance posting. Only cleared net funds count.

For an obsolete payment-method parameter, Integration must match the original provider log to the request, timestamp and idempotency key. If an earlier correction reused the key, verify that rejection separately. Only a confirmed pre-processing rejection qualifies for a scoped server attestation. Finance must review the same amount and confirm again under fresh authority. The corrected parameters use a separate stable key and the original request ID. Any uncertain result stays held. Remove the attestation after use. Before rollback, disable submission, preserve the send markers and reconcile by reference. Do not restore the old combined payout action for open transfers.

### Local single-operator sandbox

For an explicitly authorized synthetic Stripe test only, the server grant can pin one local operator UUID in `sandboxOperator`. Omit it to retain independent review. The same operator can confirm setup in the Integration and Finance views, approve the claim in Claims Review, then check the payer balance and reserve in Finance. Verify the destination and confirm the payout separately. The reservation records `STRIPE_SINGLE_OPERATOR` with the operator, claim and connection. Changing the operator changes the connection fingerprint. Group reservations and other payment routes retain their existing rules. Keep external delivery off. A locally published 835 proves only the local archive step.

### Process and verify

Claims Review confirms the 837 and rate and approves the claim. By default a different Finance employee opens **Operations → Finance → Payments → View payment**. Match the schedule, payable, employer balance, recipient and test bank before reserving. Confirm the provider and select **Authorize transfer** for the displayed amount. The transfer funds the connected account. The claim stays reserved. Verify the transfer and destination, then separately confirm **Authorize bank payout** for the same amount. An old confirmation cannot authorize the next step. Only opaque references, payment amounts, currency and destination information leave the service.

Confirm transfer and payout references separately. A pending payout stays in flight. **Check and record settlement** performs a fresh provider lookup and requires paid status, amount and reference agreement. Inspect the linked 835 under the run's initiation or settlement policy. Reconcile after acknowledgment. Epic posting and external pickup need independent evidence.

| Situation | Finance action |
| --- | --- |
| Missing or changed binding, stale approval or insufficient funds | Keep the hold. Integration verifies configuration and Finance rechecks funding. |
| Lost response | Check status using the original reference. A missing reply never authorizes another send. |
| Confirmed transfer without a payout attempt | Wait for connected funds. Confirm **Authorize bank payout** to finish only the second leg. |
| Failed, canceled, reversed or conflicting evidence | Stop and compare provider history with the ledger. No automatic refund, return posting or replacement. |
| Rollback | Set authorization false and retain the same grant identity and database for lookup. Disable the connection to stop all access. Reconcile outstanding attempts before reconnecting. |

After building, run `node scripts/operations-stripe-drill.mjs` and repeat with `CLAIMS_PAYOUT_BROWSER=1` against disposable local PostgreSQL. These tests inject offline Stripe responses and exercise the Operations API. Set `SCOPE_SHOTS` to a private directory for screenshots. A successful drill does not prove sandbox settlement. Review the [workflow](workflows/funding.md) separately before approval.

## Check a connection separately

The connection test below uses a fixed amount. Claim payment tests use approved schedule amounts.

Open [Operations → Payments](http://127.0.0.1:4311/operations?tab=Payments). In the Finance sandbox, follow **Payment integrations** to Settings. Choose **Transfer and bank payout** if a workflow selector appears. In the local sandbox, choose **Check recipient and funds**, review the test recipient and choose **Confirm $1.00 test transfer** within two minutes. Cancel invalidates the confirmation. Refresh to see the recorded reference and receipt. **New simulation** resets only the local test bank.

The default exercise needs no subscription, vendor login or external connection. The bank deliberately drops the initial reply. The API checks the original reference and shows acceptance only after matching the receipt. A local API restart clears this in-memory exercise. The full [Demo pipeline](http://127.0.0.1:4311/demo/pipeline) and claim payment register are independent.

## Compare a scheduled payment locally

The $1 connection check and merchant purchase remain separate from claim reimbursement. Run `node scripts/payment-runtime-drill.mjs` with the disposable test database. After reviewer approval and Finance reservation, the drill compares the professional and facility schedule entries, billed amounts, adjustments and payable cents. A local Stripe transport checks each transfer and payout against the reservation and the 835. It rejects insufficient funds, an attempted transfer of the billed amount and a payout differing by one cent. Lost replies recover by reference without another transfer.

For a private schedule review file, run `node scripts/stripe-schedule-preview.mjs /path/to/review.json`. This optional check exercises positive, exact one-unit amounts for unflagged ASP, outpatient per-visit and inpatient per-case or per-diem rows. It prints aggregate counts only. Flagged, fractional-cent, percentage, unsupported and zero amounts stay out. This checks amount handling only. It does not price a claim, select a contract or establish the meaning of a rate.

Both checks use in-memory Stripe responses with fixture credentials. No private rates, claim information or funds leave the machine. Hosted sandbox testing is pending. Before repeating the approved synthetic claim examples there, verify the sandbox destination, funding and separate transfer and payout confirmations. Keep the direct purchase fee outside the claim calculation.

## Optional Stripe Connect sandbox

This exercises Stripe API authentication and a human confirmation for a fixed USD 1.00 test transfer to a connected account. The account email is a recipient check. It does not authenticate the employee or route the transfer. The application sends no email. Stripe acceptance does not prove ACH delivery or bank settlement. The exercise cannot reserve a claim, post a ledger entry, trigger an 835 or release real funds.

1. In a [Stripe sandbox](https://docs.stripe.com/sandboxes), use a **test connected account created within the same platform test environment**. Confirm an active transfers capability, a readable account email matching the intended Rezilient test address and at least USD 1.00 in the available test balance. Use test data only. No live credentials, real bank details or claim identifiers belong in this workflow.
2. Outside the repository, store a private JSON file readable by the API container. Use four required fields and optionally specify a test bank. Never paste the secret into chat, Jira, a command line or the browser.

| Field | Value |
| --- | --- |
| `key` | Use a restricted sandbox key beginning with `rk_test_` where permitted. The adapter also supports `sk_test_`. Never use live keys. |
| `account` | Test connected account ID beginning with `acct_` |
| `email` | Exact intended connected account email at `rezilienthealth.com` |
| `reference` | One lowercase UUID for this exercise, for example from `node -p "crypto.randomUUID()"` |
| `testBank` | Optional test bank ID beginning with `ba_` on the connected account. Omit for transfer-only testing. |

3. Set `CLAIMS_STRIPE_TEST_FILE` to the absolute path. Add `-f compose.stripe-test.yaml` after the normal Compose files when starting the API. With the standard local stack and a current build, run `docker compose -f compose.yaml -f compose.stripe-test.yaml --profile app up -d --build --no-deps api`. Keep local preview overrides in the same order if using them. Only the API receives the file. Removing the overlay and recreating the API restores the local exercise.
4. Select **Employee session → Finance → Simulate sign-in**. Check for **Stripe Connect sandbox**, review the masked destination and confirm the fixed amount. Check the transfer in the same sandbox using the displayed receipt. Preserve the reference across reloads and restarts. Use a new UUID only for a deliberate new exercise after resolving the prior one.

Only use the loopback synthetic preview. Simulated roles are selectable by local users. They do not establish real employee identity or dual approval. The Stripe rehearsal is disabled in managed access mode. No live payment authority is implied.

## Optional connected account payout

Finance can rehearse a [manual payout](https://docs.stripe.com/connect/manual-payouts) after the $1 transfer. Use a dedicated sandbox connected account with manual payouts enabled and a US dollar [test bank](https://docs.stripe.com/connect/testing). The platform must be permitted to read the connected account and its external bank, read platform and connected balances, list and create transfers, and list and create connected payouts. Keep account administration with the account owner.

1. Confirm the transfer. A transfer credits the connected account. It provides no proof of an external payout.
2. Choose **Check payout status**. Verify the masked bank identifier. If funds are unavailable, wait for the connected test balance. The rehearsal never funds the account automatically.
3. Choose **Confirm $1.00 test payout** within two minutes or cancel. Only the fixed amount, currency, method, configured destination and opaque test references go into the payout. No patient or claim records go to Stripe.
4. Check the same reference again. Compare the payout receipt and status in Stripe. Pending and in-transit payouts remain open. A failed or canceled payout requires Finance review. A paid sandbox payout can later fail. This is a status lookup, with no webhook or actual ACH settlement.

Use one dedicated test bank with fewer than 100 payouts. A partial history, missing receipt after submission or conflicting evidence holds the exercise. Keep the same configuration and persistent attempt volume through restarts. Never clear the attempt or change the reference to retry an uncertain result. The transfer and payout use independent confirmation tokens and idempotency keys. Neither action updates a claim, the ledger or an 835.

## Recovery and verification

- The running API checks that its attempt directory is still present, writable and unchanged before offering confirmation and again before recording a new transfer attempt. If storage changes during confirmation, the outcome may show as uncertain. Restore the original volume and check the same reference. A fresh directory after a restart cannot establish whether an earlier submission occurred.
- A shortfall stops before submission. Recheck after the sandbox balance is available.
- A missing email, mismatched destination, inactive capability or failed API authentication prevents confirmation. Verify the private settings in the same sandbox.
- After a timeout, check the original transfer group. Immediately before the test adapter submits, the API exclusively creates an empty file named for the exercise UUID under `.local/review/stripe-attempts` on the shared review volume. A second API instance or a restarted API using that volume can check the same reference but cannot submit it again. Check transfer status to retrieve a delayed receipt. A failed check or a marker alone does not prove acceptance. Preserve the volume and marker even if the test account shows no transfer yet. If the volume is lost or rolled back, pause the rehearsal and compare the original reference with the sandbox records before proceeding. Keep the original reference, inspect the test dashboard and resolve any discrepancy before replacing configuration. The reference also supplies the [Stripe idempotency key](https://docs.stripe.com/api/idempotent_requests). The app checks [transfer history](https://docs.stripe.com/api/transfers/list) and validates the exact destination, group, test flag, amount, currency and reversal state.
- Run `npm run check` and, with the local web preview running, `node scripts/payment-rehearsal-browser.mjs`. These tests use loopback and in-memory substitutes. Separate evidence from a configured Stripe sandbox is still required.

See [Connect transfers](https://docs.stripe.com/api/transfers/create) and [test environments](https://docs.stripe.com/testing).

## Signed claim payment review

The separate signed employee workflow hides the standalone $1 test. Run `node scripts/bank-review-browser.mjs` after building the web app, with disposable PostgreSQL available. The drill starts a temporary preview and uses three generated claims, a temporary signed Finance session and a loopback bank. It verifies that a rejected instruction cannot be repeated, an uncertain result can be checked without submitting, and an accepted instruction cannot settle before the bank confirms it. A browser-only shared bank reference must withhold disputed daily totals and show both claims without issuing a payment command. The final manual return must put $125 back into the outstanding balance. See [Finance operating steps](OPERATIONS.md#test-bank-confirmation-and-rejection).

## Restoring payee enrollment

Finance must match each signed enrollment decision to a saved result before relying on a recipient. A missing final revocation can leave an apparently valid sequence ending in approval. New audit events identify the employer, contract, plan, site and mapping together by a digest. A missing result blocks that mapping across directory revisions, including new enrollment decisions. Other verified mappings remain available.

Older records keep their original signatures. If a legacy audit event has no matching result and no scope, hold all enrollment checks in that database. Operations must recover the original result and verify the backup before Finance rechecks. Never replace a missing decision with a new approval. A restored revocation keeps funding blocked.

## AWS Parameter Store option

For the standard local stack, use this option in place of the private JSON file and its Compose overlay. Keep the same recipient, optional test bank and exercise UUID across restarts.

1. In the AWS test account in `us-east-1`, create **SecureString** `/rez-claims/sandbox/stripe/rehearsal` through Parameter Store. Enter the JSON fields in the table above as one object. Use a restricted `rk_test_` key where possible. A dedicated sandbox can also use `sk_test_` with broader test permissions. Keep the publishable key, claims, bank routing details and patient data out of the object. Restrict read access to `ssm:GetParameter` for that parameter and the needed KMS decrypt permission. Keep write access separate.
2. Allow the key to read the test recipient, balance and transfer history. Bank testing also needs connected bank and payout reads. Finance submission requires test transfer write access and, if enabled, test payout write access. A successful read check cannot establish write permission.
3. With Node 24, current workspace dependencies and a running local database, run these commands from the checkout root.

```sh
aws sso login --profile test-sso
npm run build
npm run stripe:ssm -- check
```

The check reads the encrypted configuration via AWS CLI and issues only Stripe GET requests. It reports balance readiness and existing exercise activity without printing credentials or recipient identifiers. A shortfall can be expected before funding. For an existing transfer, recover the original receipt before any further action.

4. To explicitly replace the local simulator with the test connector, run the following on a trusted development host. The last command recreates only the API and clears its in-memory simulation.

```sh
docker compose --profile app build api
npm run stripe:ssm -- start
```

The launcher passes decrypted JSON through the Compose child process environment to a [Compose secret](https://docs.docker.com/reference/compose-file/secrets/). Only the API mounts it. Protect the Docker host, process environment and container storage accordingly. Do not trace the launcher or dump its environment. Repeat the start command after rotation. To return to the simulator, recreate the API with `docker compose -f compose.yaml --profile app up -d --no-deps --force-recreate api`.

5. Verify the recipient in Finance. The separate transfer and optional bank payout each require human confirmation. Capture the masked receipts and verify the outcome in Stripe before changing the reference. A sandbox result supplies no evidence of production ACH settlement.

### Integration boundary

WakeMed funds the intended claims workflow. The Finance rehearsal models a transfer to a test provider account and an optional payout from that account to its test bank. The test amount is independent of fee-schedule pricing. Keep 835 delivery through FinThrive and Epic posting reconciliation separate. Before any production design decision, confirm account ownership, provider onboarding, funding authority, supported payout rails and reconciliation evidence. Design durable, authenticated event handling with duplicate and out-of-order delivery tests before relying on asynchronous outcomes.

Invoicing, Billing and Tax would require separate decisions about the customer, invoice terms, recurring charges and tax treatment. This exercise does not provision those products or charge patients.

## Direct merchant test in Operations

This independent exercise tests a buyer purchase from a synthetic seller. The provider receives a direct charge, pays Stripe processing fees and retains responsibility for refunds and disputes. Stripe collects eligible losses under the selected configuration. This exercise never uses the employer-funded balance, identifies a patient or advances a claim. [Workflow diagram](workflows/direct-test.md).

### Setup for the sandbox operator

1. Use an isolated local synthetic database with migrations applied. Run `npm run build`. Keep the existing transfer overlay off. Never expose the local role simulator through a public tunnel.
2. Enable `CLAIMS_DIRECT_TEST=on` only in a private development API process. Use the variable names in `.env.example`. Provide a stable seller UUID, synthetic Rezilient email, two-letter country, seller HTTPS website and a dedicated HTTPS return origin as described below. Confirm the actual sandbox fee in cents (0–99) before enabling. Each order is USD 1.00. The automated fixture uses five cents only for the test.
3. Use the normal local database and API environment with the values in step 2 and the two signing secrets. Run `npm run stripe:merchant` from the built checkout to load the existing test key from SSM into the loopback API process. This launcher ignores the transfer recipient and leaves SSM unchanged. Alternatively supply the sandbox secret server-side through secure environment injection. Never paste it into a shell command. Provide the snapshot and thin signing secrets. Set API version `2026-12-16.endive`. Signed events are stored as minimal activity records, deduplicated by Stripe event ID. Use the separate webhook destinations below. Each route verifies its own signature and event format without falling back to the other route.
4. In the Finance simulation, open **Operations → Settings → Payment integrations** and select **Stripe seller and purchases**. This choice appears only when the server enables the seller exercise. Choose **Guide me through setup**. Create one test seller. The server associates its Accounts v2 ID with the configured seller UUID. The seller has both merchant and customer configurations and a full Stripe Dashboard.
5. Choose **Continue with Stripe**. Complete hosted onboarding using Stripe test values. Never send a bank number or onboarding link to an agent. If a link expires, return to the authenticated panel and request a fresh one. Refresh status after returning. Card acceptance, visibility of a default USD bank and payout capability are separate checks. When Stripe limits access to bank evidence, the seller verifies it in their own Dashboard.
6. Confirm the purchase, refund, decline and disputed purchase individually. The API uses Stripe test payment methods, including the dispute fixture corresponding to the test card ending 0259. A full refund returns the purchase amount and leaves the application fee in place. Check the direct charges in the connected Dashboard and platform fee separately. No transfer or payout is initiated by this exercise.
7. Refresh status to review signed events. If a response is lost, retry only the same unresolved order with its original idempotency key. After 23 hours the API blocks uncertain retries pending manual investigation. Keep the same seller UUID and database across restarts. A different exercise requires a separate seller and explicit setup.

### Guided assistance and testing

The Finance workspace can read `GET /api/direct-test/guide` for the same next step as the manual panel. The response contains only a title and instructions. It carries no permission to create an account, access a bank, accept terms, charge a card or issue a refund. Any future assistant should consume this projection using the existing authorized workspace. Do not expose the raw workspace to an external assistant.

Run `npm run test:direct` with an isolated local preview and disposable PostgreSQL runner. This uses mocked Stripe HTTP responses and real SDK signature verification. It does not establish external sandbox acceptance.


### Verify sandbox webhook listeners

Run `npm run stripe:listeners` on the built checkout with the Stripe CLI installed, test-sso signed in and the sandbox key staged in Parameter Store. This short POSIX probe connects two Stripe CLI listeners to a temporary loopback verifier, checks locally signed fixtures in both directions, then stops both processes. It creates no payments or accounts and retains no signing secrets. Passing the probe establishes listener connectivity and signature handling only. The browser drill separately checks the application routes and database.

For an interactive test, start these in separate private terminals with sandbox authentication. Use the API port configured for the exercise.

```sh
stripe listen --all-snapshot --events-from all --forward-to http://127.0.0.1:4310/webhook --forward-connect-to http://127.0.0.1:4310/webhook
```

```sh
stripe listen --all-thin --events-from all --forward-to http://127.0.0.1:4310/webhook/thin
```

Pass each listener's signing secret privately to the API as `STRIPE_TEST_SNAPSHOT_SECRET` or `STRIPE_TEST_THIN_SECRET` respectively. Keep the CLI output private. Resume the Finance exercise after starting the API. Confirm a real sandbox account update arrives on the thin route and a sandbox payment event arrives on the snapshot route. Match the seller's activity history to Stripe before recording acceptance. Unrelated signed accounts are acknowledged without applying changes. A successful HTTP response alone is insufficient evidence.

## Hosted onboarding return path

Run `npm run stripe:return` in a separate process with only the public `STRIPE_TEST_ORIGIN`, `CLAIMS_DIRECT_TEST=on`, `CLAIMS_ENV=local` and `CLAIMS_DATA_MODE=synthetic`. The listener binds to 127.0.0.1 port 44319. Keep API keys, signing secrets and database access out of this process.

Use an approved dedicated HTTPS hostname and a trusted TLS terminator on the same machine. Preserve the configured Host, overwrite X-Forwarded-Proto with https, disable query logging, and forward only GET requests to the three exact paths below. Deny every other path. Never expose the local web app, role simulator or API. Use the same dedicated origin in the merchant API. Keep the private Finance app on 127.0.0.1 port 4311 in the browser running the exercise.

| Browser return | Finance action |
| --- | --- |
| `/sandbox/return` | Refresh status and verify account capabilities and bank readiness. |
| `/sandbox/refresh` | Choose Continue with Stripe and confirm a fresh onboarding link if needed. |
| `/sandbox/payment` | Refresh the original order and compare signed provider events before retrying. |

The listener discards query values and redirects to the Finance seller workflow in local Payment integrations. If that exercise is no longer enabled, the return page shows its unavailable status. Opening the transfer exercise requires a separate choice. It cannot change account or payment state. Before a hosted test, verify all three routes through the approved HTTPS host and verify that unrelated paths are unavailable. Local route tests do not establish external connectivity.

Run `npm run build`, then `npm run test:direct` with the local drill database available. The drill starts its own temporary web preview and uses a fixture transport. Run `node --test scripts/merchant-return.test.mjs` to check redirect behavior independently.

## Routing a reserved claim

The local claims store accepts an optional server-side `PaymentRoutes` registry. This remains an isolated test configuration. A connection represents one immutable adapter and credential scope for a synthetic funding account (the batch ID). Assign a new connection UUID when replacing either. Never reuse an ID for a different destination. The default application does not register a bank.

1. At reservation, resolve the selected connection for the funding account. Require funding, claim payout, lookup, settlement and return capabilities. A merchant charge capability alone cannot authorize a claim. Persist the connection UUID with the claim in the reservation transaction. Roll back the entire group if the connection changes between members.
2. Use that original connection for initiation, delayed confirmation, settlement, reconciliation and returns. A changed selection applies only to new reservations. If the original connection is unavailable, disabled or out of scope, hold the operation. Restore access to the original connection and look up the existing reference. Never resubmit an uncertain payment through a replacement.
3. Keep older unbound reservations on the original single-bank workflow. The multi-connection registry refuses to infer a destination for them. An unconfigured store cannot initiate a bound reservation.

Run `node scripts/bank-dispatch-drill.mjs` after building the API and worker. The drill includes a separate two-adapter exercise in a disposable database. It verifies a dropped confirmation, restart, revoked access, late lookup, settlement, duplicate return, group rollback and subsequent reservation. Both adapters are synthetic. Provider onboarding, external settlement and Finance acceptance require separate evidence.

## Persistent payment setup · sandbox

The optional `paymentSetup` store accepts server-registered synthetic adapters, scoped profile references and an organization grant resolver. Pass the store as the bank argument of `createLocalClaims`. Only an authenticated employee workspace with a matching grant can access `/api/payment-integrations`. The standard runtime leaves the registry unconfigured. This exercise does not authorize external access.

```mermaid
flowchart TD
  A[Integration admin confirms connection] --> B[Test funding access and required capabilities]
  B -->|Missing access| C[Record failed test and correct access]
  C --> B
  B -->|Passed| D[Independent Finance review]
  D -->|Confirm funding, payee and payout readiness| E[Verified]
  E --> F[Integration admin selects for new reservations]
  F --> G[Reserve against this connection]
  G --> H[Separate Finance authorization and bank checks]
  F -->|Disable| I[Hold new use and preserve history]
  I -->|Reconnect same identity| B
  F -->|Select another verified connection| J[Keep earlier reservations on original connection]
```

Every accepted action writes an immutable account revision and an attributed audit event together. The employee must confirm the current profile and account revision. A separate Finance reviewer must attest to all three checks. The verifier cannot select their own decision by changing roles. A disabled connection needs a fresh test and verification before existing work can resume. Selection is a separate step for future reservations. No setup step initiates a payment.

The connection list returns a masked destination and supported capabilities. It omits endpoint and credential references. Changing the provider, endpoint reference, credential scope, organization, destination or capabilities requires a new connection identity. Keep the original configuration for pending work. Resolve credential values only on the server.

Run `node scripts/payment-setup-drill.mjs` after building the API and worker. The drill uses disposable synthetic organizations and a loopback bank. It is also part of the existing bank dispatch check. Hosted vendor authorization and business approval remain open.

### Review the setup in Operations

In an employee workspace with the sandbox registry configured, open **Operations → Settings → Payment integrations**. Finance can also open it from **Payments**. The standard runtime hides this section until the server supplies a registry. The synthetic Connect seller exercise remains separate.

1. As Integration admin, choose an assigned connection, review the masked destination, connect and test. Check the latest test result before handing off.
2. As a different Finance employee, open **Verify readiness**. Confirm the funding account, payee destination and payout readiness separately. Leave the review pending if any evidence is missing.
3. Return to Integration admin to select the verified connection. Review recent activity and confirm that no payment was created. Disable and reconnect to repeat the checks.
4. Run `node scripts/payment-settings-browser.mjs` against a local build with disposable PostgreSQL. The browser drill tests both roles and verifies the confirmation controls at phone, tablet and desktop widths. Set `SCOPE_SHOTS` to a private directory to capture the synthetic panels.

### Setup guidance and access failures

The setup guide uses the same role, revision and readiness checks as the manual flow. Changing roles cannot make an employee independent of their earlier work. Another qualified employee must take over. An unavailable bank or missing capability requires Integration review.

```mermaid
flowchart TD
  A[Integration tests the connection] --> B{Access confirmed?}
  B -->|Yes| C[Independent Finance review]
  B -->|No| D{Known access or capability gap?}
  D -->|Yes| E[Integration restores access or requests a supported connection]
  E --> F[Refresh readiness]
  F --> A
  D -->|No| G[Check authorization, service status and balance response]
  G --> H{Use an authorized assistant?}
  H -->|Yes| I[Suggest first check and record the revision]
  H -->|No or unavailable| J[Integration investigates manually]
  I --> J
  J -->|Issue addressed| A
  J -->|Evidence missing| K[Keep on hold]
  C -->|All checks confirmed| L[Independent Integration admin selects bank]
  C -->|Unconfirmed| K
  L --> M[New reservations only]
```

The optional diagnostic requires an explicitly supplied server-side assistant. Standard Compose supplies none. The setup host can inject a provider with a `complete` method into `paymentRuntime`. The model sees only the role, readiness flags, allowed next step, missing capabilities and up to three recent test outcomes. It may prioritize one of three manual checks. The cause remains unconfirmed. All three checks remain available even when the request times out or output fails validation. Only the local test provider has been exercised.

The API rechecks employee access and the connection revision before returning guidance. The audit records the suggested check, employee, connection and revision separately from approval. No assistant can attest to funding, select a bank or submit a payment through this endpoint.

### Enable the managed synthetic registry

Start with the [dedicated employee workspace](SCHEDULE_PROCESSING.md). Keep the normal local preview, Demo and merchant test processes separate. Use the dedicated managed database for a single synthetic organization and employer group. Prepare synthetic local runs first. Choose the full UUIDs of ready, error-free local batches belonging to this workspace. Exclude S3 exchange batches. Each batch represents an isolated funding account.

Create a private `.local/managed/payment-registry.json` using the exact synthetic organization and group in the trusted workspace. Replace the example account with a prepared batch ID.

```json
{
  "organization": "SYN-ORG",
  "group": "SYN-GROUP",
  "accounts": ["df7f73b5-9aff-4d25-8ef0-4dc348118029"]
}
```

Validate the configuration before starting the isolated stack.

```sh
docker compose -f compose.yaml -f compose.managed-test.yaml -f compose.payment-test.yaml --profile app config --quiet
docker compose -f compose.yaml -f compose.managed-test.yaml -f compose.payment-test.yaml --profile app up -d --build --wait
```

The final overlay enables only the managed sandbox registry. The employee gateway supplies verified grants. Sign in through that gateway, open Settings → Payment integrations and select the funding account. Both test banks share that batch's balance. The alternate bank intentionally drops the first reply. Confirm the original receipt through lookup. Bank receipts survive API restart. Finance must confirm settlement separately. A return in the isolated bank book is evidence for a separate return posting. Neither adapter sends funds outside the local database.

Do not remove old accounts from the registry while they have outstanding work. Disable new use through the settings workflow. Preserve the managed database and original registry mapping. Removing the overlay hides setup and blocks dispatch for bound reservations until their original registry is restored.

Run `node scripts/payment-runtime-drill.mjs` for the isolated receiver exercise. It covers disabled and invalid configuration, separate workspace scopes, a provider switch, lost response, restart, separate settlement, a synthetic bank return and duplicate protection. Run it against disposable local data only. For each of the two release timings, the drill maps synthetic companion records into paid professional and institutional test 835s. It checks the claim reference, payment trace, service amounts and adjustments before comparing archived files, pickup and acknowledgment. See [remittance delivery](workflows/remit.md).

The [S3 rehearsal](../scripts/payment-s3-rehearsal.mjs) passes those exact released 835 bytes through the S3 adapter with an in-memory client. It verifies separate private archive and write-only exchange destinations, a lost upload reply and a retry after restart. The retry cannot overwrite the first file or establish delivery. No AWS account is contacted.

The test compares independent posting reports and checks that a bank return keeps the unpaid amount in the register after restart. A disputed reversal shows the observed zero without allocating a second balance. The unaffected claim remains eligible for Finance review. See [settlement and returns](workflows/settlement.md). These local files and reports provide no evidence of Stripe settlement, FinThrive delivery or Epic posting.

### Exercise the managed payment host

With Docker running and the workspace built, run `node scripts/payment-host-drill.mjs` from the repository root. The drill creates a unique Compose project with loopback ports, its own database, an ephemeral signing key and synthetic employee grants. It stages one funded batch, starts the managed worker and API, checks reviewer exclusion, and walks through connection, testing, independent Finance verification and selection. It then restarts the API and checks that Finance still sees the selected connection. The project and its volumes are removed on exit. This exercise does not contact Stripe or use the browser role simulator.

### QuickBooks capability review · December 28, 2026

Keep QuickBooks out of the claims bank selector. No QuickBooks adapter or authorized sandbox company has been verified here. Finance can evaluate accounting sync separately from the choice of bank.

| Capability | Evidence and decision |
| --- | --- |
| Accounting and reporting | The [BillPayment entity](https://developer.intuit.com/app/developer/qbo/docs/api/accounting/all-entities/billpayment) can represent a vendor payment. Evaluate read-back against an existing synthetic settlement. Enable neither sync nor reporting until Finance approves the mapping. |
| Merchant collection | [Customer charges](https://developer.intuit.com/app/developer/qbpayments/docs/api/resources/all-entities/charges/) have a different direction from paying a provider. Keep collection disabled for claims. |
| Funding and provider payout | [Intuit Developer Support](https://help.developer.intuit.com/s/question/0D5TR00001cQaWJ0A0/is-supported-api-or-partner-access-available-to-submit-us-quickbooks-bill-pay-ach-payments-and-mailed-checks) confirms that the public accounting API cannot initiate Bill Pay ACH or mailed checks. Require separate partner documentation and authorization before proposing a payment adapter. |
| Lookup, events, settlement and returns | An accounting record cannot establish a bank outcome. Continue to require the original payment connection and bank evidence. Never use accounting sync to trigger a second payout, release a hold, issue an 835 or confirm Epic posting. |

For an accounting pilot, Integration must obtain an authorized US test company and development app under the [Intuit sandbox guidance](https://static.developer.intuit.com/output_html/qbo/docs/develop/sandboxes/sandbox-faqs.html). Bind consent to the intended company and employer scope. Start with synthetic records and a read-only application workflow. Keep all writes disabled pending independent Finance approval.

Compare vendor, currency, amount and payment reference to the immutable settlement. Exercise an exact match, partial payment, missing entry, ambiguous duplicate, reversal, disconnected account and wrong company. Record the comparison and route differences to Finance. A retry must preserve the same accounting link and leave the original settlement, remittance and posting statuses unchanged.

### Automatic funding requests

Set `CLAIMS_FUNDING_MONITOR=on` only on the synthetic test server with the Stripe test registry. Default is off. At startup and every minute the server checks the selected authorized connection, reads the latest deposit and Stripe balance, then rechecks the route and outstanding obligations under lock. No open browser is required. The monitor runs only while the server and test connection are available.

Select the payer in Finance and open **Funding history** for the latest 50 requests. Stripe cash precedes local reservations. Pending deposits never increase availability. An uncertain transfer, stale evidence or dispute pauses calculation. Check the payer balance again before confirming funding. With two approvals Finance must first prepare the request manually.

### Employer group settings

Open **Finance → Funding policy** or **Settings → Finance settings → Funding policy** in a managed Finance session. Integration owns connection setup. Select a verified employer group and check the payer and masked account. Enter USD amounts, review the changes and confirm. The target must exceed the protected reserve. The refresh threshold must fall between them, inclusive. Setting both lower values to $2,500 protects that amount. A higher threshold requests replenishment earlier. Existing configurations retain a zero protected reserve until Finance saves a revision.

The payer account identifies the organization, group and payer across runs. Finance can change the three amounts for an active target-based account. The initial deposit, transaction limits, approval rules and recipients remain separate. Each confirmed change records an immutable revision and actor. Unsent requests are superseded. An in-flight funding request must be reconciled first.

On the next balance check, subtract untransferred commitments and the reserve once from cleared cash. Hold the payment if it would breach the reserve. Request the larger of the target gap and the amount needed to cover all commitments plus the reserve. A threshold-only request does not itself prevent reservation. Ambiguous transfers, pending deposits and stale evidence retain their separate controls. Local runs without a bound connection retain their own simulated ledger.

For the original WakeMed sandbox configuration with zero protected reserve a balance of $2,500 with no shortfall needs no request. At $2,499.99 the request is $7,500.01 toward the $10,000 target. A larger approved claim can trigger a request above the threshold. Changed requirements supersede unsent requests. Fees reduce net deposits. No employer notice, deposit, reservation or payment is initiated by polling.

Run `node scripts/funding-monitor-drill.mjs` with the disposable local PostgreSQL runner to exercise threshold crossing, concurrent checks, unavailable reads and recovery without changing Stripe.

### Finance funding requests by employer

Open **Finance → Funding requests** to see open requests by payer, group and organization. Search by name or group ID. **View recent requests** includes prior activity from the latest 50 records per connection. **View account** opens the matched funding controls. A missing or ambiguous connection requires Integration review. Viewing the queue never submits a deposit.

```mermaid
flowchart TD
  A[Balance check] --> B[Internal request by employer]
  B --> C[Finance reviews amount and deadline]
  C --> D[Confirm test funding]
  D --> E{Deposit evidence}
  E -->|Unconfirmed| F[Verify original deposit before retry]
  E -->|Pending| G[Await clearance]
  E -->|Cleared| H[Record net and fees in recent requests]
  H -->|Dispute| I[Finance investigation]
  C -. Future outbound channel .-> J[Sent with delivery evidence]
  J --> K[Await employer authorization and funding]
  K --> L[Received with deposit reference]
  L --> M[Reconciled against employer ledger]
```

The outbound branch remains disabled. Sandbox submission cannot establish employer notification, authorization or reconciliation. A cleared receipt records the net deposit at that time, not the current spendable balance.

### Rejected Stripe sandbox transfer

Finance keeps the original reservation. An empty Stripe lookup, timeout or missing response does not establish a rejection. Integration compares the original sandbox POST /v1/transfers log to the payer, destination, USD amount, transfer group and dispatch time. Keep payout and remittance on hold while the outcome is unknown.

- A new HTTP 400 response with a valid Stripe request ID and the exact recipient capability error records a rejection automatically.
- For historical attempts, Integration can supply a matched log through the host-only Operations grant field `rejectedTransfer`. Include `request` (Stripe request ID), `observed` (UTC request time), `platform`, `destination`, `group` (original transfer group), `currency` (usd), `cents`, `status` (400) and `reason` (insufficient_capabilities_for_transfer). Finance reviews the matched log and confirms **Record rejected transfer**. This step never sends funds.
- The Finance card automatically checks the payer balance after a recorded rejection. If the check fails or expires, use **Recheck payer balance** in the same card. Verify recipient readiness and the existing reservation before choosing **Approve payment**. This permits one replacement transfer under the original group with a distinct idempotency key. Preserve the first attempt, rejection and replacement authorization in the audit trail. A second failure or lost response requires investigation. Bank payout remains a separate decision.

See the [funding workflow](workflows/funding.md) for the decision path.

### Rollback of funding policy and transfer recovery

Disable new reservations, funding submissions and dispatch before changing versions. Preserve both append-only tables, the original reservation, transfer group and all attempt markers. Reconcile open commitments and Stripe outcomes by employer. Keep writes disabled until the deployed version enforces the saved reserve and recognizes prior attempts. An older writer can miss both safeguards.
