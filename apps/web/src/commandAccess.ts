import { createContext, useContext } from 'react';

export const WorkspaceEvidence = createContext<{
  read: (path: string, options?: RequestInit) => Promise<Response>;
  confirm: (signal: AbortSignal) => Promise<void>;
} | null>(null);

export function useWorkspaceEvidence() {
  const evidence = useContext(WorkspaceEvidence);
  if (!evidence) throw Error('Employee workspace unavailable');
  return evidence;
}

type Submit = (path: string, options: RequestInit) => Promise<Response>;
export const WorkspaceSubmit = createContext<Submit | null>(null);
export function useWorkspaceSubmit() {
  const submit = useContext(WorkspaceSubmit);
  if (!submit) throw Error('Employee workspace unavailable');
  return submit;
}

export class VerificationError extends Error {}
export class BankStatusError extends VerificationError {}
export async function checkCommandAccess(response: Response) {
  const status = response.status;
  if (status === 401)
    throw Error('Your session changed or expired. Sign in again before continuing.');
  if (status === 403)
    throw Error(
      'Your role cannot perform this action on this run. Ask an administrator to check access.',
    );

  if (status !== 409) return;
  const body = await response.json().catch(() => null);
  switch (body?.reason) {
    case 'independent_finance':
      throw new VerificationError(
        'A different Finance employee must handle payment. The employee who approved the claim cannot reserve or initiate its payment.',
      );
    case 'employee_evidence':
      throw new VerificationError(
        'Payment paused. Ask Finance to verify the signed reviewer and reservation records before continuing.',
      );
    case 'bank_authorization_missing':
      throw new BankStatusError(
        'The bank already has this instruction. Local authorization is missing. Finance must reconcile the original records before continuing. No new payout was sent.',
      );
    case 'bank_rejected':
      throw new BankStatusError(
        'The test bank rejected the payout. Keep the reservation on hold and ask Finance to check the original instruction.',
      );
    case 'bank_funding':
      throw new VerificationError(
        'The bank balance is too low. Verify available funds before initiating the payout.',
      );
    case 'recipient_readiness':
      throw new VerificationError(
        'Blocked pending Integration. Verify the provider account and its active Stripe recipient transfer capability. Then recheck readiness.',
      );
    case 'transfer_not_located':
      throw new BankStatusError(
        'No matching transfer found. Finance must keep the reservation and ask Integration to compare the original Stripe request with the recipient configuration. Do not resend.',
      );
    case 'bank_verification':
      throw new BankStatusError(
        'The bank result could not be verified. Check the original payment reference with Finance. Do not issue a new payout.',
      );
    case 'rejection_review':
      throw Error(
        'The claim changed or this rejection was already reviewed. Check the refreshed 835 response.',
      );
    case 'return_review':
      throw Error('The return changed or was already reviewed. Check the refreshed claim history.');
    case 'ledger_conflict':
      throw new VerificationError('Ask Finance to verify the run ledger in Operations → Payments before continuing.');
    case 'bank_history':
      throw new VerificationError(
        'Ask Finance to compare the settlement and return history with the original bank statement before continuing.',
      );
    case 'bank_reference':
      throw new VerificationError(
        'This bank reference is already in use. Search all runs for the reference and compare the original payment or return with the statement before retrying.',
      );
    case 'schedule':
      throw new VerificationError(
        'The fee schedule no longer matches the original import. Ask Pricing to verify the schedule version and rates before retrying.',
      );
    case 'roster':
      throw new VerificationError(
        'The eligibility roster no longer matches the original import. Ask Benefits to verify coverage for the service dates before retrying.',
      );
    case 'reference':
      throw new VerificationError(
        'The saved reference version could not be verified. Ask an administrator to check the original import before retrying.',
      );
    case 'remittance':
      throw new VerificationError(
        'Ask Operations to verify the 835 file, recorded delivery and gateway reply before reconciliation.',
      );
    case 'acknowledgment':
      throw new VerificationError(
        'The intake acknowledgments could not be verified. Ask Operations to compare the 999 and 277CA with the original 837 receipt and delivery history before retrying.',
      );
    case 'submission':
      throw new VerificationError(
        'The recorded claim could not be verified against the original 837. Ask Operations to compare the receipt and service lines before retrying.',
      );
    case 'review_history':
      throw new VerificationError(
        'The review history could not be verified. Ask Operations to check the audit trail and assigned team before retrying.',
      );
    case 'reprice':
      throw new VerificationError(
        'The recorded decision could not be reproduced. Review eligibility and line amounts with Benefits and Pricing before retrying.',
      );
  }
}

// A reviewer must make a fresh decision after reconnecting.
export const immediateCommand = { networkMode: 'always', retry: false } as const;

async function submitOnce(
  submit: Submit,
  route: 'operations' | 'local-runs' | 'local-references',
  command: unknown,
  uncertain: string,
) {
  if (!navigator.onLine)
    throw Error('You are offline. No request was sent. Reconnect and review the current status.');
  const response = await submit('/api/' + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
    body: JSON.stringify(command),
  }).catch(() => null);
  if (!response || response.status >= 500) throw new UnconfirmedCommand(uncertain);
  return response;
}

export async function postCommand(
  submit: Submit,
  route: 'operations' | 'local-runs',
  command: unknown,
) {
  const response = await submitOnce(
    submit,
    route,
    command,
    route === 'local-runs' && command && typeof command === 'object' &&
      'action' in command && command.action === 'review_update'
      ? 'Check the latest review history before trying again. The update may have been saved.'
      : 'Check the latest claim history and payment status before trying again. The request may have been saved.',
  );
  await checkCommandAccess(response);
  return response;
}

export async function saveDirectoryChange(
  submit: Submit,
  route: 'operations' | 'local-references',
  change: unknown,
) {
  const source = route === 'operations' ? 'employer history' : 'saved versions';
  const response = await submitOnce(
    submit,
    route,
    change,
    'The change may have been saved. Refresh and check ' + source + ' before trying again.',
  );
  // Leave conflict details for the form that submitted the change.
  if (response.status === 401 || response.status === 403) await checkCommandAccess(response);
  return response;
}

export class UnconfirmedCommand extends VerificationError {}
