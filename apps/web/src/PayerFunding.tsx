import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PaymentSetupBoard } from '@rez-claims/contracts';
import { immediateCommand, useWorkspaceSubmit } from './commandAccess.js';
import { money } from './demoModel.js';

type Route = PaymentSetupBoard[number];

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
  if (!source) return null;
  const available = check.isError || check.isPending ? null : source.available;
  const preview = claim && !claim.dispatched && !source.events.length;
  const after = preview && available !== null ? available - claim.amount : null;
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
    {check.isError ? <p role="alert">Balance unavailable. Check again.</p> :
      preview && <small>Reservation holds funds locally. Only the transfer reduces the payer balance.</small>}
  </section>;
}
