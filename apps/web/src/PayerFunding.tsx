import { useState, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PaymentSetupBoard } from '@rez-claims/contracts';
import { immediateCommand, useWorkspaceSubmit } from './commandAccess.js';
import { money } from './demoModel.js';

type Route = PaymentSetupBoard[number];

export function useExpiredBalance(expires?: string) {
  const [expired, setExpired] = useState('');
  useEffect(() => {
    if (!expires) return;
    const timeout = setTimeout(() => setExpired(expires), Math.max(0, Date.parse(expires) - Date.now()));
    return () => clearTimeout(timeout);
  }, [expires]);
  return !!expires && (expired === expires || Date.parse(expires) <= Date.now());
}

export function PayerFunding({ route, claim, disabled }: {
  route: Route;
  claim?: { amount: number; dispatched: boolean };
  disabled: boolean;
}) {
  const submit = useWorkspaceSubmit();
  const cache = useQueryClient();
  const check = useMutation({
    ...immediateCommand,
    mutationFn: async () => {
      const response = await submit('/api/payment-integrations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-synthetic-run': '1' },
        body: JSON.stringify({
          action: 'balance', account: route.account, connection: route.id,
          revision: route.revision, profileRevision: route.profileRevision, confirmed: true,
        }),
      });
      if (!response.ok) throw Error();
      PaymentSetupBoard.parse(await response.json());
    },
    onSettled: () => cache.invalidateQueries({ queryKey: ['operations', 'payment-routing'] }),
  });
  const source = route.stripe;
  const position = source?.position;
  const expired = useExpiredBalance(position?.expires);
  if (!source) return null;
  const available = check.isError || check.isPending || expired ? null : source.available;
  const preview = claim && !claim.dispatched && !source.events.length;
  const after = preview && available !== null ? available - (source.bound ? 0 : claim.amount) : null;
  return <section className="payer-funding" aria-label="Payer funding">
    <div><strong>{source.payer} · {source.offline ? 'Offline test' : 'Stripe sandbox'} · …{source.platformSuffix}</strong>
      {!claim && route.current && <button className="claim-button" disabled={disabled || check.isPending}
        onClick={() => check.mutate()}>Check payer balance</button>}
    </div>
    <dl aria-live="polite">
      <div><dt>Available at last check</dt><dd>{available === null ? 'Unverified' : money(available)}</dd></div>
      {claim && <div><dt>Claim amount</dt><dd>{money(claim.amount)}</dd></div>}
      {preview && <div><dt>{after !== null && after < 0 ? 'Funding needed' : 'Projected after transfer'}</dt>
        <dd>{after === null ? '—' : money(Math.abs(after))}</dd></div>}
    </dl>
    {position && <>
      <small>Checked {new Date(position.observed).toLocaleString()} · {expired ? 'Refresh required' : position.unknown ? 'Transfer outcome unconfirmed' : 'Payer account'}</small>
      <details>
        <summary>Funding breakdown</summary>
        <dl>
          {([['Cleared balance',position.cash],['Pending deposits',position.pending],
            ['Reserved',position.reserved],['Committed',position.committed],['Settled',position.settled],
            ['Returned',position.returned],['Unconfirmed',position.unknown]] as const).map(([label,cents]) =>
              <div key={label}><dt>{label}</dt><dd>{money(cents)}</dd></div>)}
        </dl>
        <small>Only untransferred reservations reduce the cleared balance. Pending deposits cannot fund claims.</small>
      </details>
    </>}
    {check.isError ? <p role="alert">Balance unavailable. Check again.</p> :
      preview && <small>Reservation holds funds locally. Only the transfer reduces the payer balance.</small>}
  </section>;
}
