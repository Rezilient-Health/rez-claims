import { z } from 'zod';

const key = z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/);
const synthetic = z.string().regex(/^SYN-[A-Z0-9-]{4,36}$/);
// References only. An address, raw message or credential is never a valid route.
export const TestMailbox = z.strictObject({
  mailbox: synthetic,
  contacts: z.array(z.strictObject({
    organization: key, group: key, recipient: synthetic,
    partner: z.enum(['REVENUE_INTEGRITY','FINTHRIVE','ELIGIBILITY','RATE_OWNER','BANK','ROSTER_OWNER']),
    issue: z.enum(['CODING','SOURCE','DELIVERY','COVERAGE','TERMS','SETTLEMENT','PARTICIPATION']),
    from: z.iso.date(), through: z.iso.date(), approval: z.uuid(),
  }).refine(c => c.from <= c.through)),
});
export type TestMailbox = z.infer<typeof TestMailbox>;

export const contactOptions = ['STANDARD','INCLUDE_REFERENCE','REQUEST_TIMELINE'] as const;
const option = z.enum(contactOptions);
const common = {
  requestId: z.uuid(), context: z.string().regex(/^[a-f0-9]{64}$/),
  sequence: z.int().nonnegative(), option,
};
export const contactCommands = [
  z.strictObject({...common, action:z.literal('SAVE_CONTACT_DRAFT')}),
  z.strictObject({...common, action:z.literal('SUBMIT_TEST_REQUEST'), confirmed:z.literal(true),windowChecked:z.literal(true).optional()}),
  z.strictObject({...common, action:z.literal('RECORD_SECURE_REQUEST'), confirmed:z.literal(true), windowChecked:z.literal(true).optional(), reference:synthetic}),
] as const;
export type ContactCommand = z.infer<(typeof contactCommands)[number]>;

export const ContactView = z.strictObject({
  context: common.context, sequence: common.sequence, option,
  recipient: synthetic.nullable(), state:z.enum(['NEW','DRAFT','SUBMITTED','MANUAL']),
  delivery:z.enum(['UNKNOWN','BOUNCED','DELIVERED','REPLY']).nullable(),
  secureFollowup:synthetic.nullable().optional(),
  reply:z.uuid().nullable(), reference:z.string().nullable(), at:z.iso.datetime().nullable(),
});
export type ContactView = z.infer<typeof ContactView>;

// Editing is limited to verified clauses. No user, model or inbound text is interpolated.
export function codingMessage(id: string, correction: boolean, edit: ContactView['option'], terms=false, roster=false, external?:'SETTLEMENT'|'DELIVERY') {
  const question = external==='SETTLEMENT' ? 'Please confirm the settlement status and effective date for the original transfer. Do not initiate another payment.'
    : external==='DELIVERY' ? 'Please confirm pickup and supply the missing acknowledgment for the original 835 through the file exchange.'
    : roster ? 'Please confirm provider participation for each service date and role. Include the effective dates and roster version.' : terms
    ? 'Please confirm the applicable signed schedule entry and effective dates. If multiple entries apply, provide the signed precedence rule.'
    : correction
    ? 'Please provide the separate corrected 837 through the agreed file exchange and confirm its submission reference.'
    : 'Please verify the submitted code and modifiers against the original billing record. Confirm whether a correction is required.';
  const extra = {
    STANDARD: '', INCLUDE_REFERENCE: ' Include this case reference in the reply.',
    REQUEST_TIMELINE: ' Please confirm the expected response date.',
  }[edit];
  return 'Case ' + z.uuid().parse(id) + ' · ' + question + extra + ' Return supporting evidence through the approved secure channel.';
}

// Only opaque metadata is accepted from an isolated inbox. Never deserialize a reply body.
export const ContactReceipt = z.strictObject({
  eventId:z.uuid(), organization:key, group:key, mailbox:synthetic, sender:synthetic,
  requestId:z.uuid(), messageId:z.uuid(), threadId:z.uuid(),
  revision:z.int().positive(), kind:z.enum(['UNKNOWN','BOUNCED','DELIVERED','REPLY']),
  occurred:z.iso.datetime(),
});
export type ContactReceipt = z.infer<typeof ContactReceipt>;

export const ReceiptReview = z.strictObject({
  receipt:z.uuid(), revision:z.int().positive(), sequence:z.int().min(0).max(1),
  outcome:z.enum(['MALFORMED','UNMATCHED','CONFLICT','OUT_OF_ORDER','UNKNOWN','BOUNCED']),
  at:z.iso.datetime(), message:z.uuid().nullable(), reference:synthetic.nullable(),
});
export const ReviewReceipt = ReceiptReview.pick({receipt:true,revision:true,sequence:true}).extend({
  action:z.literal('REVIEW_RECEIPT'), confirmed:z.literal(true), reference:synthetic,
  decision:z.enum(['VERIFY_SOURCE','KEEP_ISOLATED','SECURE_FOLLOWUP']),
});
export type ReviewReceipt = z.infer<typeof ReviewReceipt>;

export const MailboxSetup = z.strictObject({
  fingerprint:common.context, sequence:common.sequence,
  mailbox:synthetic.nullable(), enabled:z.boolean(), selected:z.boolean(),
  routes:TestMailbox.shape.contacts,
  status:z.enum(['UNCONFIGURED','NO_ROUTE','AMBIGUOUS','READY','ACTIVE','CHANGED']),
});
export type MailboxSetup = z.infer<typeof MailboxSetup>;
export const ConfigureMailbox = MailboxSetup.pick({fingerprint:true,sequence:true}).extend({
  action:z.literal('CONFIGURE_MAILBOX'), confirmed:z.literal(true), enable:z.boolean(),
});
export type ConfigureMailbox = z.infer<typeof ConfigureMailbox>;
