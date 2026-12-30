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

## January 4–8 employee connector checklist

RP-1744 adds an optional synthetic workspace with an [employee gateway](../apps/api/src/employeeGateway.ts) and a separate [Okta test adapter](../apps/api/src/employeeProvider.ts). Its server-side authorization code exchange uses [PKCE](https://developer.okta.com/docs/guides/implement-grant-type/authcodepkce/main/). Both the existing offline harness and the employee connector remain separate from partner file exchange, eligibility and MPI.

| Owner | Evidence required before tenant testing |
| --- | --- |
| Security | Approve the isolated test environment, exact application origin, assignments, audit access, incident contact, restore owner and rollback window. Record separate authorization to contact the tenant. |
| Tenant administrator | Register a confidential web client in an approved test tenant. Record the custom issuer ending in `/oauth2/<server-id>`, client ID, HTTPS callback `/api/employee/callback` and application sign-out destination `/signed-out`. Use the same app origin for both paths. Confirm code flow, S256, client secret basic, RS256 and scopes `openid groups`. |
| Tenant administrator | Confirm a stable subject, boolean employee claim and exactly one app-filtered assignment in the ID token groups array. The ID token audience equals the client ID. Confirm test employees, disabled account, conflicting groups, unassigned users and a partner denial case. No need for an engineer to hold tenant administrator rights. |
| Integration | Compare the two registration records. Verify issuer keys, approved TLS routing to one isolated instance, time sync and rotation procedure. Restrict access to the test network. Exclude callback queries, cookies and credentials from logs. Use opaque secret references in evidence. |
| Operations | Pin one employer and group. Review each employee ID, subject, role and grant revision. Rotate the grant ID on changes. Document who can remove grants and verify revocation. |

### Test configuration

The connector is absent by default. Validate the Compose configuration without starting services.

```sh
docker compose -f compose.yaml -f compose.managed-test.yaml -f compose.employee-test.yaml --profile app config --quiet
```

The final override sets `CLAIMS_EMPLOYEE_OIDC=okta-test` in a dedicated project. Only the local synthetic managed mode is eligible. Keep payment configuration, laboratory role switching and merchant setup off. Retain the existing managed test workspace and grant file formats. Never mount operational volumes. The following read-only test inputs are private.

| Mount under /run/secrets | Required contents |
| --- | --- |
| claims_registration | Reviewed `expected` and `supplied` records as above with test environment, approved issuer and exact URLs. The rehearsal example cannot activate this adapter. |
| claims_employee_groups | Same issuer, clientId, revision and assignmentRef as the registration. Same organization and group as the workspace. An assignments object maps each permitted tenant group to one team below. |
| claims_grants | Internal assignments with stable sub, employeeId, grantId, organization, group and role. Scope the file to this issuer and customer. |
| claims_oidc_secret | Confidential client credential supplied through the authorized secret store only. |

| Team | Required internal role | Access in this connector |
| --- | --- | --- |
| Integration, Operations, Audit | observer | Separate team identity confirmations only. No claim data or report access. |
| Benefits | benefits | Assigned schedule evidence |
| Claims Review | reviewer | Assigned schedule review |
| Pricing | pricing | Assigned rate and coding review |
| Finance | finance | Assigned financial review within the scoped workspace. No payment dispatch. |
| Administration | admin | Restricted schedule administration |

One group must match one current grant. No combined role. Existing service permissions and evidence checks still apply. This test route excludes local runs, demo controls, partner access and external funding. Changes to registration or team mapping require a restart. Apply urgent removal to internal grants immediately. A tenant-only change may take until fresh sign-in to appear. Tenant-wide logout and automated provisioning remain open.

### Evidence and recovery

1. Run `npm run check`, then `node scripts/employee-connector-browser.mjs`. The offline adapter tests use signed fixture responses. Browser checks substitute the identity provider and follow the app through sign-in, scoped review, logout and denial. Run `node scripts/managed-processing.mjs` against disposable PostgreSQL to verify stored audit attribution and existing grant checks.
2. During authorized testing, verify the signed response against the registered issuer, audience, public keys and one-time state, nonce and browser binding. Record the outcome, revision, environment, timestamp and test owner for each positive and negative case. Compare the team label with the approved grant. Check provider cancellation, expiry, duplicate callbacks, role conflicts and stale workspace rejection.
3. Revoke a test grant during review and confirm access stops on recheck. Sign out of Claims and verify the old session fails after restart. Confirm the event history in `audit_events` for employee_access and the durable sign-out record. The app clears its own session and requests fresh login. Verify tenant-specific sign-out behavior separately.
4. The single-instance gateway stores opaque browser session references in Secure, HttpOnly, SameSite=Lax host cookies. Login attempts expire after two minutes. Sessions expire at the earlier of assertion expiry and five minutes. A restart discards both. Stop entry on a directory or audit failure. Suspend ingress and stop the test instance for rollback. Preserve evidence, remove the override and verify that the previous managed boundary is still required before restoring access. Never open a fallback laboratory role.

Keep tenant validation, security approval, workflow sign-off and production activation pending until evidence is recorded separately.
