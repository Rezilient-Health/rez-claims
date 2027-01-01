# fixtures

Synthetic 837/835 and acknowledgment fixtures with independent expected outputs. No source sample files were supplied for this setup.

[Provider roster extract](provider/roster.csv) supplies one synthetic active period for the Unknown provider case. Use it in Benefits roster review with generated data only. See the [comparison workflow](../docs/CLAIMS_ORCHESTRATION.md#benefits-roster-inspection-in-local-claims).

## WakeMed group 837 rehearsal

In Settings → EDI templates → Explore format, choose a WakeMed test claim. Inspect SBR03 (SYN-GROUP), CLM01, subscriber and dependent loops, service dates, SV1 or SV2, and the envelope controls. Download 837 saves the original synthetic bytes. The example picker runs locally and never imports claims into the payment queue.

The test host maps SYN-TEST / SYN-GROUP to WakeMed. The documents use test partner identifiers, fictional patients, and test mode. They are not certified partner files. The isolated tests use synthetic schedule rates only. A schedule match requires further review and never authorizes payment.

```mermaid
flowchart TD
  A[Local test inbox] --> B[Archive bytes and verify 837P or 837I envelope]
  B --> C{Compare ISA13 and digest}
  C -->|Same file| D[Link earlier receipt]
  C -->|Different file with reused ISA13| E[Integration hold]
  C -->|Distinct| F[Check SYN-GROUP and claim details]
  F --> G[Check subscriber, service totals and claim frequency]
  G --> H[Original claim schedule review or hold]
  G --> I[Replacement or void requires original evidence]
```

Start with the professional office visit and institutional ED visit. For the two replay tests use the office visit as the first receipt. The replacement and void use assumed test payer controls SYN-PCN-101 and SYN-PCN-102 respectively. Matching a prior payer record remains a separate check.

Regenerate the browser examples with `node scripts/wakemed-group.mjs`. Run `node --test scripts/wakemed-group.test.mjs` to exercise the local folder adapter, archival integrity, delivery comparisons and submission gates. The suite does not create employer registrations or change the shared claims database.

### WakeMed flow coverage

Run `npm run test:wakemed` after building the workspace with the local test Postgres server on port 54329. It creates and drops a disposable database. No shared employer, balance, claim or file exchange is changed.

* **837 inspection** covers 32 professional and 18 institutional examples, including every 837P/I case in the submission fixture library. A replay deliberately shares the original bytes. The reused ISA13 case has different content. A missing member ID and both secondary payer cases fail strict payer verification. Subsequent parsing of those examples is diagnostic only.
* **Operations** uses the separate 14-case worker fixture set. The drill registers WakeMed once, links dated coverage by patient and checks queue ownership. Expired coverage retains the historical enrollment. A malformed ISA has no trusted patient identity. Neither may acquire payment rights.
* **Finance** checks five approved examples against local test rates. The professional and facility claims reconcile. Multi-line and multi-unit claims receive rejected 999 and TA1 responses respectively, blocking reconciliation. The modifier example reconciles and then records a bank return. Repeated reservations and repeat payment attempts must fail.
* **Holds** cover an unlisted code, possible duplicate, unknown provider, expired coverage, below-rate charge and zero payable. Intake rejects an exact duplicate, malformed ISA and reused control number. All nine block reservation.

These are independent test layers. The browser files are inspection inputs, and the worker tests use abbreviated envelopes with companion records. A test group identifier alone cannot authorize a Stripe payment.
