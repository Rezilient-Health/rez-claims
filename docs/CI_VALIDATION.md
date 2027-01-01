# Claims validation

**Every PR** keeps the existing `check` job. It installs dependencies, builds the workspaces, runs unit tests and local smoke checks, and validates Compose configuration. Markdown-only changes stop here. The workflow compares the proposed merge to its base parent. If the comparison fails, it runs the code checks.

**Code PRs** also exercise PostgreSQL, the synthetic API and web stack, intake, role handoffs, mobile review and mock payments. The checks below retain coverage of recent failures. Run the corresponding command locally with the synthetic test stack for a focused reproduction.

| Failure or risk | PR check | Expected behavior |
| --- | --- | --- |
| Pending 835 hidden | `npm run test:exchange -- --browser --restore` | Finance can compare a reply. Only the authorized role can record it. |
| Technical pricing hold | `node scripts/pricing-job-browser.mjs` | Recovery remains available with either assistance preference. |
| Specialist note and return | `npm run test:browser` and `node scripts/specialist-return-browser.mjs` | Select the outcome and confirm evidence before returning a finding. |
| Alerts close while a claim loads | `node scripts/alert-browser.mjs` | The selected Finance filter survives a delayed batch response. |
| Receipt ID resembles a response | `npm run test:control-pickup` | Withheld responses stay hidden, including on IDs containing 999. |
| Touch drag and cost sharing | `node scripts/phone-demo.mjs` | Reordering persists and the member breakdown opens at all three phone widths. |
| Mock payment session mismatch | `node scripts/payment-rehearsal-browser.mjs` | The same workspace supplies identity and payment evidence. Restart recovery creates no second transfer. |

**Main and manual full runs** retain every original command in order, including return-first exchange, contention, failure injection, broader browser scenarios, reports, signed sessions and recovery drills. These extended checks can first reveal a regression after merge. For changes affecting those areas, run the relevant extended drill before merge or use Actions → Validate framework → Run workflow on the branch once manual dispatch is available on the default branch.

Feature pushes without a PR no longer start validation. Updating a PR cancels its superseded run. Separate PRs and main runs do not cancel each other. For failures, inspect the first failed step on the current head, preserve the reproduction and promote recurring failures to the PR set. Do not retry a failing test until the failure is understood.

## Measuring usage

[Sample full run](https://github.com/Rezilient-Health/rez-claims/actions/runs/50556389710) took about 20 minutes across timed steps. Compare comparable runs using Actions job durations and check billed usage separately. Canceled runs can consume minutes before cancellation.

## Local escalation and resolution checks

Run these browser checks against a fresh workspace build using the disposable test database harness. They exercise synthetic operator roles and leave existing Operations records alone. Run them locally before the phase PR. They do not add hosted CI jobs.

| Command | Required result |
| --- | --- |
| `node scripts/exchange-referral-browser.mjs` | Verify rejected controls, unavailable assistance, request and reply references, disputed replies, stale handoffs, Operations ownership, restored evidence and unchanged payment history. |
| `node scripts/manual-roles-browser.mjs` | Check the available actions for Claims Review, Benefits, Pricing, Finance, Integration and read-only access. |
| `node scripts/specialist-return-browser.mjs` | Retain edits after a decline or lost response. Require explicit return evidence and preserve the policy hold. |
| `node scripts/roster-freshness-browser.mjs` and `node scripts/roster-reply-browser.mjs` | Recheck dated evidence and hold expired or conflicting entries through concurrent reviews. |
| `node scripts/plan-rule-browser.mjs` | Exercise both internal confirmation paths and keep the claim held after the specialist returns it. |
| `node scripts/reservation-referral-browser.mjs` | Disallow payout with conflicting reservation evidence. Verify role restrictions, referral, lead review and recovery. |
| `node scripts/bank-review-browser.mjs` | Check Finance actions against payment evidence, return history and reconciliation requirements. |

For manual-only coverage, build to a separate temporary directory so the normal preview stays available.

```sh
manual_dir=$(mktemp -d)
(cd apps/web && VITE_CLAIMS_ASSISTANCE=off ../../node_modules/.bin/vite build --outDir "$manual_dir") &&
  CLAIMS_MANUAL_DIST="$manual_dir" node scripts/manual-roles-browser.mjs
```

A stored preference for assistance must leave the manual workflow usable with the policy disabled. Verify on supported devices before employee acceptance.
