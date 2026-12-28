# Payment authorization rehearsal

Open [Operations → Payments](http://127.0.0.1:4311/operations?tab=Payments). In the local sandbox, choose **Check recipient and funds**, review the test recipient and choose **Confirm $1.00 test transfer** within two minutes. Cancel invalidates the confirmation. Refresh to see the recorded reference and receipt. **New simulation** resets only the local test bank.

The default exercise needs no subscription, vendor login or external connection. The bank deliberately drops the initial reply. The API checks the original reference and shows acceptance only after matching the receipt. A local API restart clears this in-memory exercise. The full [Demo pipeline](http://127.0.0.1:4311/demo/pipeline) and claim payment register are independent.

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
