# Employer priority review

RP-1804 · Managed workspace · Synthetic cases only

```mermaid
flowchart TD
  Start[Employer calls about one claim] --> Verify{Claims Review or Operations verified caller and employer authority?}
  Verify -->|No| Stop[Withhold details. Operations checks caller authority]
  Verify -->|Yes| Find{Existing open inquiry?}
  Find -->|Yes| Update[Record callback with a new secure reference]
  Find -->|No| Match{One assigned 837 matches CLM01 under current employer policy?}
  Match -->|Ambiguous| Trace[Add receipt ID and verify source]
  Trace --> Match
  Match -->|Unavailable| Hold[Ask Operations to verify archive and assignment]
  Match -->|Yes| Open[Confirm reason and secure reference]
  Update --> Queue[Prioritize current task and preserve original opening time]
  Open --> Queue
  Queue --> Scope{Assignment still verified?}
  Scope -->|No| Pause[Operations sees hold count only. Check archive and employer assignment]
  Pause -->|Verified recheck| Queue
  Scope -->|Yes| Review{Can the owning role proceed?}
  Review -->|Blocked| Lead[Flag for Operations lead. Keep original controls]
  Lead --> Queue
  Review -->|Yes| Task[Continue normal claim checks with existing owner]
  Task --> Result{Verified callback and outcome?}
  Result -->|No| Queue
  Result -->|Yes| Close[Claims Review or Operations closes only the inquiry]
```

## How to verify

Use **Employer called** in the managed Claims Review workspace. Record the test 837 reference, reason and a new opaque secure case reference. Confirm caller authority outside the application. No call is placed. A repeated call uses **Inquiry history**. The receiving team sees **Review task** and retains its existing checks. An Operations lead flag preserves the original owner. Each event records the employee, task revision, time and reference. Closing the inquiry leaves claim processing and payment unchanged.

The current implementation requires an assigned managed task and an accessible archived 837. Unmatched intake and pre-task rejections require source verification. A missing match never authorizes disclosure. Keep external sending disabled.

## Related implementation and tests

- [Routing and report boundaries](../../packages/domain/src/employerInquiry.ts) and [domain tests](../../packages/domain/tests/employerInquiry.test.ts)
- [Employer scope and history](../../packages/db/src/employerInquiries.ts) and [transaction checks](../../packages/db/src/scheduleWorkspace.ts)
- [Queue and callback controls](../../apps/web/src/EmployerInquiries.tsx) and [browser drill](../../scripts/provider-review-browser.mjs)
- [Intake rejections](intake.md) and [batch reporting design](../CORRESPONDENCE.md)
