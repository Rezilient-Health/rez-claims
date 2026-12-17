# WakeMed claim walkthrough

[Start the local workspace](LOCAL_DEVELOPMENT.md) and open [Demo](http://127.0.0.1:4311/demo). **Review queue** opens first. Select a claim row for its next action or **Details** for the sample record. Filter by **Escalated** to see the reason and open the claim for guidance. For an escalated sample at receipt, choose **Reopen for review** to begin intake. During processing, use **Resolve hold** for a review hold or submit a corrected 837 for a rejected submission. Demo has separate history from Operations.

Open [Pipeline](http://127.0.0.1:4311/demo/pipeline) to inspect files and payments. Each of the 24 samples has an independent walkthrough. Select **Review 837** on a received claim to inspect the submitted services and billed amount. **Process claim** opens the walkthrough. Each step identifies the responsible role and the next action.

## Review an 837 or 835

From **Received claims**, use **Review 837** to see the professional or institutional claim, member and facility, claim reference, service date and submitted charges. After sending the remittance, choose **Review 835** on its **Outbound** row or the matching **Payments** row. Compare the payment trace, adjustments, payment total and 999 acknowledgment. The walkthrough also links directly to the documents for its run.

These views are read-only summaries from synthetic records. They contain no original X12 files. Closing the drawer returns to the current list without advancing the claim.

## Follow a claim

1. Open [WM-10481](http://127.0.0.1:4311/demo/flow?claim=WM-10481) for a standard claim. Archive the submission, accept the file to return a 999 and accept the claim to return a 277CA. Rejecting the interchange or an exact duplicate stops processing until a corrected submission arrives.
2. Verify the member and provider, then price the services. [WM-10480](http://127.0.0.1:4311/demo/flow?claim=WM-10480) pauses at coverage verification. **Resolve hold** applies the displayed sample finding and returns the claim to pricing. An escalation during manual review returns to review after resolution. Both paths require explicit claim approval.
3. Approve the claim and prepare a payment run. [Payments](http://127.0.0.1:4311/demo/pipeline?view=payments) shows the employer, payment trace and current state. Each run has its own fictional $5,000 account. **Simulate shortfall** leaves the account $50 short and blocks release. Replenish it and repeat the check.
4. Confirm funding and switch to the simulated approver role. **Approve & reserve funds** reduces the available balance. **Pay WakeMed via Demo Bank** initiates the transfer. The amount remains reserved until simulated settlement.
5. Send the 835 and inspect it in [Outbound](http://127.0.0.1:4311/demo/pipeline?view=outbound). Check the claim reference, billed lines, adjustments, payment total and shared trace. Match the incoming 999 to acknowledge delivery. The bank still owes the transfer.
6. Simulate settlement to move the reservation into **Paid to WakeMed**. Reconcile the bank reference, trace and remittance amount to close the run. Restarting creates another run and retains earlier documents, reconciled payments and [Activity](http://127.0.0.1:4311/demo/activity). Complete any reserved payout before restarting.

[Review queue](http://127.0.0.1:4311/demo/queue) retains the original sample review statuses and filters. The walkthrough begins at receipt even for an existing queue example. Archiving starts the walkthrough and replaces the sample review status. Open the claim from the queue to continue.

## Limits

This single-process preview shares one local reviewer across sessions. The API validates actions and revisions and atomically replaces a local event file in the Docker `review_data` volume or host `.local/review` directory. Removing that volume clears history. The intake database is separate.

Amounts, evidence, bank balances and role changes are illustrative. The demo uses one claim per run and sends the remittance at initiation for illustration. [Q2](DECISIONS.md) remains open. No authenticated separation of duties, live eligibility, approved schedule, production audit, actual X12 exchange or bank connection is involved.
