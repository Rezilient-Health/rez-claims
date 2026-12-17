# WakeMed review preview

Open [the local workspace](http://127.0.0.1:4311/demo) after [starting Compose](LOCAL_DEVELOPMENT.md). Select **Demo → Review queue**. The queue contains 24 invented claims. All billed amounts and evidence are illustrative.

1. Search for **WM-10481**. Open the claim, inspect the billed lines and select **Mark reviewed**. If previously reviewed, use **Reopen** first.
2. Open **Demo → Activity** and select an action to return to its claim. Refresh to verify the history remains.
3. Open **WM-10482**. The potential duplicate can be escalated. The API prevents completing unresolved exceptions.

Status cards filter the queue. Search matches claims, member IDs, employers and facilities. Employer and reason filters combine with search. Reset clears all filters.

## Boundaries

The local API validates fixed commands and checks the review revision before saving. Each change replaces the local event file atomically. Docker stores it in the review_data volume. Host development uses the separate ignored .local/review directory. Removing Compose volumes clears history. Browser smoke checks leave sample activity visible.

This single-process preview shares one local reviewer across sessions. It has no authenticated identities or production audit trail. Sample statuses are independent of claim disposition. No X12 files, signed rates, actual eligibility, AI recommendations, payment approvals or remittances are involved. Production review remains tracked by E1 and E2.
