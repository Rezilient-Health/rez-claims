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
