# Employee access review · RP-1744

**Hold activation.** Only internal employees are in scope. Partners exchange files through their assigned connectors. Neither employer funding nor a file exchange account grants employee access.

## Registration evidence

Security records the expected settings for a single environment. The tenant administrator supplies an independent dated registration record. Use opaque references for assignments, provisioning instructions and rotation ownership. Never include credential material, employee lists or patient data. Keep both inputs in the controlled review location.

After building the contracts workspace, run `node scripts/employee-registration.mjs < /path/to/review.json`. The input is an object with these two fields.

| Field | Contents |
| --- | --- |
| `expected` | Environment-specific registration from Security |
| `supplied` | Object with `registration` from the tenant team, an opaque `recordRef`, and UTC `recordedAt` and `expiresAt` timestamps |

Both registration objects use the following shape. The example is fictional.

```json
{
  "environment": "rehearsal",
  "revision": "rev-1",
  "issuer": "https://directory.invalid/claims",
  "clientId": "synthetic-client",
  "audience": "claims-test",
  "callback": "https://app.invalid/callback",
  "signedOut": "https://app.invalid/out",
  "employeesOnly": true,
  "assignmentRef": "groups-v1",
  "provisioningRef": "procedure-v2",
  "rotationOwnerRef": "security-team"
}
```

Use a separate record for rehearsal, test and production. The local comparison requires HTTPS, exact registered locations and a common application origin for redirect and logout. Security must review these proposed constraints with the tenant team. An invalid or stale record exits with an error. A match still requires source verification and dated authorization for the reviewed revision. The tool cannot authenticate the author, change configuration, enable login or contact a tenant.

## Rehearsal and release decision

The [review diagram](workflows/review.md) starts with the offline access check. The [test harness](../apps/api/src/employeeRehearsal.ts) has no HTTP login route. The caller holds the browser binding. The fixture uses disposable keys, a two-minute single-use attempt and a workspace limited to five minutes or the earlier assertion expiry. The internal grant selects the role. Employee access applies equally to manual and assisted actions. No external party receives a workspace.

1. Security and the tenant team compare dated registration evidence. A mismatch, unavailable source or missing approval keeps live access disabled.
2. Engineering runs the [API checks](../apps/api/tests/employeeRehearsal.test.ts) with `npm test -w @rez-claims/api` after building. Verify cancellation, stale responses, unassigned employees, conflicting grants, scope isolation, sign-out and fresh login. Check the employee modal and expired access using `node scripts/managed-processing.mjs` against disposable infrastructure.
3. Operations stops the harness during an exchange. Outstanding attempts and sessions must disappear even if the stop event fails to save. Retain the failed audit result for investigation. A directory outage invalidates observed sessions. Restore the approved configuration and revocation ledger before requiring fresh authentication. Never fall back to a demo identity.
4. Security verifies the event sequence and effective role. An issuance event records creation of a candidate session. A subsequent failed check denies delivery. Keep codes, bindings, assertions and credentials out of the evidence. Verify durable revocations after restore and repeat the negative cases.
5. For any future cutover, require revision-specific sign-off from Security, Operations and the authorized release owner. On failure disable entry, invalidate sessions, preserve audit history and restore the prior approved configuration. Recheck isolation and sign-out before considering a restart.

Production tenant registration, callback transport, key rotation, browser session handling, persistent audit integration and live rollback evidence remain pending. The synthetic recorder proves event behavior only.
