# Local claims integration

Open [Review queue](http://127.0.0.1:4311/) and choose **Local claims**, or open [the integrated view](http://127.0.0.1:4311/runs) directly. Start the [local stack](LOCAL_DEVELOPMENT.md) first. The original Demo retains its own data.

## Walkthrough

1. Select when to publish a synthetic 835 summary. The starting selection is initiation. Choose settlement to test the alternate order. Click **Start local run** once. The worker needs at least two polls for new files.
2. Expect three intake rejections, six review holds and five submissions ready for manual review. The held and accepted cases entered pricing. The intake rejections have no pricing jobs. Select **Possible duplicate** and confirm a separate encounter to return it to manual review. Other unresolved evidence and zero-pay cases stay blocked.
3. Select **Professional**. The fixture bills $300.00. The synthetic schedule allows $125.00 and the adjustment is $175.00. Approve the result, reserve the funds and initiate the simulated transfer.
4. At initiation the default run makes its 835 summary available for publication. The alternate run waits until settlement. The worker publishes the local file, then the matching 999 action becomes available. Simulate settlement independently. Reconciliation requires both a matched remittance and a settled amount.
5. Refresh the page to see persisted history, the receipt and outbound references. The initial bank balance for each batch is $5,000 in simulated funds. Reserving $125.00 leaves $4,875.00 available. Settlement moves the $125.00 reservation to paid without deducting it twice. Each claim is a separate simulated payment.

## Boundaries

- Only a user-requested fixture batch enters this path. The worker creates the synthetic **rehearsal** subfolder in its local volume. It archives generated inputs and checks the stored SHA-256 before inspection. Ordinary inbound objects remain receipt-only. The two paths share receipt storage.
- The fixture is JSON containing a structural test envelope and explicitly supplied companion fields. The parser takes controls, reference and billed cents from that envelope. No production X12 loop mapping is claimed. Local TA1, 999, 277CA and 835 files are JSON summaries. The incoming acknowledgment and bank confirmation are simulated actions.
- Only intake-accepted cases receive jobs. The intake outcome, job and acknowledgment intents share a database transaction. A leased worker prices exact synthetic service codes and integer units from a dedicated proposal. The worker checks coverage against a synthetic roster and sends every priced claim to review. No AI requests, production pricing, automatic claim approvals or denials.
- The API accepts fixed synthetic actions and checks the expected revision. A batch lock protects reservations. The synthetic actors are fixed test identities. Anyone with access to this local UI can play each role. No real authentication, reviewed ledger policy, payment integration or external exchange is enabled.
- The event history records the simulated monetary steps once per claim. Publication retries use the same local document key and bytes. Journal and audit rows persist in the claims database. The UI lists the ten latest runs. Keep the stack local. Never put live data in this environment.

## Verification

After `npm run check` and the isolated database setup in [local evidence](LOCAL_EVIDENCE.md), run the following command. It uses an isolated database and temporary files.

```sh
DATABASE_URL=postgresql://claims_local:claims_local_only@127.0.0.1:54329/claims_integration_test node --test scripts/local-runs.postgres.mjs
```

Both trigger modes exercise 14 synthetic cases. The tests check calculated totals, intake errors, holds, accepted-only jobs, a competing review, restart during delivery, a one-time settlement and the published 835 amount and trace. They cannot establish partner acceptance. See [decisions](DECISIONS.md) and [S3 readiness](S3_READINESS.md).
