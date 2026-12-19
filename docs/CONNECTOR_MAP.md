# Employee access and partner file exchange

Richard confirmed the partner boundary and role-based escalation ownership on December 17, 2026. Okta is the proposed identity provider for Rezilient employees. The organization names, directory layout and employee group assignments below still need confirmation before provisioning.

```mermaid
flowchart LR
  Employee[Rezilient employee] --> IdP[Employee sign-in · Okta proposed]
  IdP --> Roles[Claims role mapping]
  Roles --> UI[Claims Operations]
  Partner[External organization] -->|Upload 837 and responses| Drop[Rezilient SFTP · inbound]
  Drop --> Worker[Claims worker]
  Worker -->|Verify originals| Archive[(Private archive)]
  Worker --> Queue[Review queue]
  UI --> Queue
  Queue -->|Escalate| Specialist[Pricing or Benefits]
  Specialist -->|Findings| Queue
  Queue -->|Approve| Finance[Finance]
  Finance -->|Authorized payout| Bank[Bank connector]
  Bank -->|Settlement and returns| Finance
  Worker -->|Acknowledgments| Pickup[Rezilient SFTP · outbound]
  Finance -->|835 at configured trigger| Pickup
  Pickup -->|Download| Partner
```

## Employee permissions

Use approved identity groups to grant application roles. Keep external organizations out of employee sign-in, the dashboard, APIs and storage credentials. The test issuer exercises one role per session. Okta integration, employee group IDs, MFA policy, session lifetime, role combinations, revocation and individual audit identity are open. An unknown role has no access. The unrestricted sandbox is for local demonstrations only.

| Employee role | Responsibility | Boundary |
| --- | --- | --- |
| Reviewer | Review, request specialist input, resolve supported duplicates and approve priced claims | Cannot close an active specialist escalation or release payment |
| Benefits | Investigate coverage, service dates and roster issues | Add findings and return only active Benefits escalations |
| Pricing | Investigate rates, service lines and adjustments | Add findings and return only active Pricing escalations |
| Finance | Reserve funds, initiate approved payouts, reconcile and handle returns | Cannot approve a claim or resolve a specialist escalation |
| Admin | Configure integrations, maintain test inputs, run batches and handle delivery exceptions | Cannot approve claims, return specialist work or release funds |
| Observer | Inspect records | No operational changes |

A role owns the escalation. Any authorized member of that role can work it. Record the request, assigned role, finding and return in history. Returning an escalation leaves other holds in place. The reviewer must approve separately. The [signed employee rehearsal](INTEGRATIONS.md) records a synthetic employee ID and acting role for each attributed event. Production directory mapping remains open. Synthetic batch review grants remain a prerequisite for both reviewer and specialist work.

### Signed payment separation

A reviewer prepares the payment by approving the priced claim. A different Finance employee must reserve and initiate payment. The synthetic verifier compares the directory fixture’s employee ID across sessions. Switching from Reviewer to Finance cannot authorize payment for a claim the same employee approved. A signed command needs a signed approval. An unsigned simulation cannot take over a signed approval. The independent Demo and role-only sandbox still use simulated actors.

The check runs under the batch lock. A conflict anywhere in a group rolls back the entire reservation, including its audit events. On **A different Finance employee must handle payment**, route the run to another Finance employee. On a missing signed record, verify the original approval and reservation history before taking further action. Do not substitute a new approval or generate a second payout.

Run `node scripts/employee-audit.mjs` against the local preview with disposable PostgreSQL to exercise same-person role changes, conflicting batches, rollback and independent reservation. The test does not authorize a bank transfer.

## Connector inventory

All paths are relative to one organization's isolated SFTP root in one environment. Folder names are proposals. The test harness uses generated paths under `rez-claims-demo/`. The worker has its own identity.

| Connector | Direction and access | Responsible role | Remaining input |
| --- | --- | --- | --- |
| 837P and 837I | Partner uploads to `inbound/claims/` | Admin monitors intake, Reviewer handles exceptions | Approved samples, guide, naming and cutoffs |
| Claim acknowledgments | Partner collects from `outbound/acknowledgments/` | Admin | Confirm required 999, TA1 and 277CA responses |
| 835 | Partner collects from `outbound/remittances/` | Finance | Trigger, balancing examples and delivery timing |
| Remittance response | Partner uploads to `inbound/responses/` | Admin | Expected response type, controls and deadline |
| Archive and working files | Worker to private storage, outside the partner root | Infrastructure | Retention, permissions and recovery |
| Fee schedule | Controlled internal import to versioned pricing data | Pricing reviews, Admin imports | Schedule, scenario transcript, effective dates and independently checked examples |
| Eligibility and provider roster | Approved feed to dated internal snapshots | Benefits | Source, schema, update cadence and stale-data policy |
| Bank | Dedicated bank service identity for balances, instructions, status and returns | Finance | Provider sandbox, release policy, settlement and return formats |

Use distinct keys and isolated roots per partner and environment. Allow inbound create and completion of a new upload only. Deny inbound listing, readback, replacement and deletion. Allow outbound listing and download only. Deny shell, forwarding, archive, working directories, other organizations and direct storage access. Confirm pickup evidence separately from a business acknowledgment.

## What is verified

`npm run test:exchange` uses distinct partner and worker keys on an in-memory loopback SFTP server. It tests new uploads, duplicate refusal, restricted directories, 835 pickup and a response upload. It also tests an internal HTTP simulator. Settings remain offline. No partner HTTP access is planned. A deployed SFTP service still needs per-organization isolation tests with multiple provisioned accounts, key rotation, monitoring and partner acceptance.

When the schedule and transcript arrive, map each scenario to source rows, dates, units, modifiers, expected allowed amounts, escalation role and expected resolution. Record ambiguous rules for review before activating pricing. Keep source documents and sensitive data outside Git.

### Test an employee mapping

Open Operations → Access → Preview employee access. Each example uses a fictional claims group. A partner example carries an administrator group to show that a group alone cannot grant employee access. The preview leaves the active session unchanged.

The disposable API drill signs employee type and group membership with an ephemeral key. It checks the mapped role against the session record after validating the token. Unknown groups, missing membership, conflicting roles, revoked sessions and mismatched subjects are denied. This strict single-role example applies only to simulated claims groups. The live directory contract and its handling of unrelated groups remain open.
