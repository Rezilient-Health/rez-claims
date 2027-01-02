# Reporting, deadlines and audit

Use [Reporting access and evidence](workflows/reporting.md) and [Queue ownership and service clocks](workflows/service-clock.md) to review the internal workflows. Diagram changes require fresh approval.

## Verify in Operations

| Scope | Review | Expected evidence |
| --- | --- | --- |
| 7.1 · RP-1743, 8.2 · RP-1804, BEN-01 | Reports → Queue aging → Timing evidence | Filter open work by team, stage and reason. Compare the UTC receipt, approval, initiation, settlement and 835 timestamps. An absent or disputed event cannot establish completion. |
| 7.2 · RP-1752, RPT-02 | Finance → Payment stages, posting and reconciliation | Separate billed, adjusted, approved, settled, returned, posted and outstanding amounts. Trace disputed bank references across runs before relying on totals. Acknowledgment alone cannot confirm posting. |
| 7.3 · RP-1756, RPT-01 | Reports → Daily claims | Choose group by name or ID. Compare receipt, first service and approval date selections. Filter by form, provider, service and status. A service match includes the entire claim. Compare daily CSV and PDF with the filtered summary. |
| 7.4 and 7.7 · RP-1756, RPT-03 | Audience preview → Reporting agreement | Employer summaries contain aggregate data. Authorized carrier and stop-loss detail use separate purposes and scopes. Revoke access or change the scope during a download to check that the prior preview cannot authorize release. |
| 7.5 and 7.6 · RP-1721, RPT-05, A2 | Settings → Audit | Search for report_export. Match the actor, time, recipient, purpose, selection, digest and byte count to the file prepared. A preparation record cannot prove delivery or acceptance. Compare claim history separately for decisions and evidence. |
| RP-1891, RPT-04 | Reports → High-dollar notifications | Confirm a Finance rule at the exact claim amount. Refresh twice and verify one inbox entry per claim and rule revision. Check another group and another recipient. A failed insert must remain retryable. |

## Decisions before external use

- Operations needs employer-approved calendars, holidays, response windows, pause rules, backup roles and escalation contacts. Queue elapsed times are wall time. The managed service clock applies configured shifts and wait rules. A 30-day example creates no contractual deadline.
- Finance and the reporting owner must confirm definitions, benchmarks, funding scope, recipients, cadence, retention and delivery channel. Keep savings unavailable without a verified baseline. Keep notices internal and independent of payment limits.
- External delivery, production approval, partner acceptance and user sign-off remain open. No employer portal is enabled.

## Recovery

Disable the employer alert rule to stop new notices. Preserve prior revisions and export receipts. If exports fail, verify audit storage and access before requesting a fresh preview. Roll back application code together across API and web while retaining additive database history. Keep external delivery disabled during recovery.
