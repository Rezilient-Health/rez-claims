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
  Update --> Queue[Prioritize inquiry and preserve original opening time]
  Open --> Queue
  Queue --> Scope{Assignment still verified?}
  Scope -->|No| Pause[Operations sees hold count only. Check archive and employer assignment]
  Pause -->|Verified recheck| Queue
  Scope -->|Yes| Source{Rejected before task creation?}
  Source -->|Duplicate| First[Operations asks Integration to trace first submission]
  Source -->|Reused control| Compare[Operations asks Integration to compare envelopes and request new control]
  First --> Original[Keep original rejected and retain report membership]
  Compare --> Original
  Original -->|Blocked| Lead
  Original -->|Verified response| Result
  Source -->|No| Review{Can the owning role proceed?}
  Review -->|Blocked| Lead[Flag for Operations lead. Keep original controls]
  Lead --> Queue
  Review -->|Yes| Task[Continue normal claim checks with existing owner]
  Task --> Result{Verified callback and outcome?}
  Result -->|No| Queue
  Result -->|Yes| Close[Claims Review or Operations closes only the inquiry]
```

## How to verify

Use **Employer called** in the managed Claims Review workspace. Record the test 837 reference, reason and a new opaque secure case reference. Confirm caller authority outside the application. No call is placed. A repeated call uses **Inquiry history**. The receiving team sees **Review task** and retains its existing checks. An Operations lead flag preserves the original owner. Each event records the employee, task or intake policy revision, time and reference. Closing the inquiry leaves claim processing and payment unchanged.

For a duplicate file or reused interchange control number, the caller can be prioritized before a task exists. Operations uses the assigned receipt and claim position. Test both the original and duplicate CLM01 without a receipt and expect an ambiguous lookup to stop. Provide the exact rejected receipt and verify **Inquiry history** shows the reason and next step. A callback requires the same verified archive. Closing the inquiry preserves the rejection report and creates no processing task.

Other unmatched receipts require source verification. A missing match never authorizes disclosure. Keep external sending disabled.

## Related implementation and tests

- [Routing and report boundaries](../../packages/domain/src/employerInquiry.ts) and [domain tests](../../packages/domain/tests/employerInquiry.test.ts)
- [Employer scope and history](../../packages/db/src/employerInquiries.ts) and [transaction checks](../../packages/db/src/scheduleWorkspace.ts)
- [Queue and callback controls](../../apps/web/src/EmployerInquiries.tsx) and [browser drill](../../scripts/provider-review-browser.mjs)
- [Intake rejections](intake.md) and [batch reporting design](../CORRESPONDENCE.md)
