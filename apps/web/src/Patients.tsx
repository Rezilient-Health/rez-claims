import { EnrollmentGuide } from './EnrollmentGuide.js';
import { useWorkspaceEvidence } from './commandAccess.js';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  checkedRegistryPage,
  RegistryClaimId,
  registryPageSize,
  type RegistryQuery,
} from '@rez-claims/contracts';
import { human } from './ReviewReason.js';

export function PatientHistoryLink({
  claimId,
  onNavigate,
}: {
  claimId: string;
  onNavigate?: () => void;
}) {
  return (
    <Link
      onClick={onNavigate}
      className="patient-history-link"
      to={'/operations?tab=Patients&fromClaim=' + claimId}
    >
      View patient history across runs
    </Link>
  );
}

export function Patients({ fromClaim }: { fromClaim: string | null }) {
  const [search, filter] = useState('');
  const [selected, select] = useState('');
  const [page, turn] = useState(0);
  const [revision, remember] = useState<string>();
  const [directoryPage, browse] = useState(0);
  const request: RegistryQuery =
    fromClaim === null
      ? {
          mode: 'browse',
          revision,
          search: search.trim(),
          directoryPage,
          selected: selected || null,
          historyPage: page,
        }
      : { mode: 'claim', claim: fromClaim, historyPage: page, revision };
  const { read: readEvidence } = useWorkspaceEvidence();
  const query = useQuery({
    queryKey: ['operations', 'patients', request],
    queryFn: async ({ signal }) => {
      if (request.mode === 'claim' && !RegistryClaimId.safeParse(request.claim).success)
        return null;
      const response = await readEvidence('/api/patients/search', {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json', 'x-synthetic-run': '1' },
        body: JSON.stringify(request),
      });
      if (response.status === 409 && (await response.json()).error === 'registry_changed')
        throw Error('REGISTRY_CHANGED');
      if (!response.ok) throw Error('REGISTRY_UNAVAILABLE');
      return checkedRegistryPage(request, await response.json());
    },
    retry: false,
    gcTime: 0,
  });
  const people = query.data?.people ?? [];
  const person = query.data?.profile;
  const total = query.data?.total ?? 0;
  const historyTotal = query.data?.historyTotal ?? 0;
  const offset = page * registryPageSize;
  function changeDirectory(next: number, reset = false) {
    remember(reset ? undefined : (query.data?.revision ?? undefined));
    browse(next);
    select('');
    turn(0);
  }
  function changeHistory(next: number) {
    remember(query.data?.revision ?? undefined);
    if (person && !fromClaim) select(person.id);
    turn(next);
  }
  return (
    <section className="panel patient-registry" aria-label="Claims patient registry">
      <div className="tools">
        <h2>Claims patient registry</h2>
        <span>Synthetic records</span>
      </div>
      <p>
        Each patient keeps one ID across submissions. Family members can share subscriber coverage.
      </p>
      {fromClaim !== null ? (
        <p>
          <Link className="patient-history-link" to="/operations?tab=Patients">
            Browse all patients
          </Link>
        </p>
      ) : (
        <>
          <div className="registry-fields">
            <label>
              Find a patient or claim
              <input
                type="search"
                maxLength={96}
                placeholder="Name, token or ID"
                value={search}
                onChange={(e) => {
                  filter(e.target.value);
                  changeDirectory(0, true);
                }}
              />
            </label>
            <label>
              Patient record
              <select
                disabled={!people.length}
                value={person?.id ?? ''}
                onChange={(e) => {
                  remember(query.data?.revision ?? undefined);
                  select(e.target.value);
                  turn(0);
                }}
              >
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name ?? p.token} · {p.count} {p.count === 1 ? 'claim' : 'claims'}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!query.isError &&
            !query.isPending &&
            (directoryPage > 0 || total > registryPageSize) && (
              <div className="tools">
                <button
                  className="link"
                  disabled={!directoryPage}
                  onClick={() => changeDirectory(directoryPage - 1)}
                >
                  Previous patients
                </button>
                {people.length > 0 && (
                  <span>
                    {directoryPage * registryPageSize + 1}–
                    {directoryPage * registryPageSize + people.length} of {total} patients
                  </span>
                )}
                <button
                  className="link"
                  disabled={(directoryPage + 1) * registryPageSize >= total}
                  onClick={() => changeDirectory(directoryPage + 1)}
                >
                  Next patients
                </button>
              </div>
            )}
        </>
      )}
      {query.isPending ? (
        <p role="status">Loading patient registry…</p>
      ) : query.error?.message === 'REGISTRY_CHANGED' ? (
        <div className="registry-refresh" role="alert">
          <strong>Refresh before continuing</strong>
          <span>The patient list, enrollment or claim history changed during review.</span>
          <button className="claim-button" onClick={() => changeDirectory(0, true)}>
            Refresh records
          </button>
        </div>
      ) : query.isError ? (
        <p role="alert">
          Cannot verify patient links or enrollment history.{' '}
          <button className="link" onClick={() => query.refetch()}>
            Retry
          </button>
          {fromClaim === null && (
            <button className="link" onClick={() => changeDirectory(0, true)}>
              Reset selection
            </button>
          )}
        </p>
      ) : !person ? (
        fromClaim !== null ? (
          <p role="alert">Cannot identify a single patient for this claim.</p>
        ) : (
          <p>No matching patient records.</p>
        )
      ) : (
        <>
          <div className="registry-profile">
            <h3>{person.name ?? person.token}</h3>
            {person.birthDate && <p>Born {person.birthDate} · Synthetic patient</p>}
            <p>
              Claims patient ID
              <br />
              <strong>{person.id}</strong>
            </p>
            <p>Individual token · {person.token}</p>
            <p>MPI not linked · Identity ownership unassigned</p>
          </div>
          <h3>Enrollment history</h3>
          {!person.coverage.length &&
            (fromClaim && (page > 0 || person.claims[0]?.sourceUnverified) ? (
              <p>
                Check the original receipt and verified patient link before setting up enrollment.
              </p>
            ) : (
              <EnrollmentGuide
                key={person.id}
                person={person}
                onSaved={() => {
                  remember(undefined);
                  turn(0);
                }}
              />
            ))}
          {person.coverage.map((c) => (
            <p key={c.group + c.revision}>
              <strong>
                {c.group} · {c.plan}
              </strong>
              <br />
              {c.start} through {c.end}
              <br />
              Eligibility ID · {c.eligibilityId}
            </p>
          ))}
          <h3>Claim history · {historyTotal}</h3>
          {person.claims.map((c) => (
            <article key={c.id}>
              {c.id === fromClaim && (
                <p>
                  <strong>Selected claim</strong>
                </p>
              )}
              <strong>
                {c.sourceUnverified ? 'Verify original 837' : c.serviceDate + ' · ' + c.type}
              </strong>
              <p>
                {c.batch ? human(c.state) : 'Indexed for review'} · Received{' '}
                {new Date(c.receivedAt).toLocaleDateString()}
              </p>
              {!c.sourceUnverified && c.relationship && (
                <p>
                  Relationship on 837 ·{' '}
                  {c.relationship === 'Self' ? 'Subscriber' : 'Dependent child'}
                </p>
              )}
              {c.sourceUnverified ? (
                <p>Check the receipt and replay history before using the service date or payer.</p>
              ) : (
                <p>Submitted payer (837) · {c.submittedPayerId} · Unverified</p>
              )}
              <p>
                Claim ID
                <br />
                {c.id}
              </p>
              <div>
                {c.batch && (
                  <Link to={'/runs?batch=' + c.batch + '&claim=' + c.id}>Review claim</Link>
                )}
                <Link to={'/operations/intake?receipt=' + c.receipt}>Open receipt</Link>
              </div>
            </article>
          ))}
          {(historyTotal > registryPageSize || page > 0) && (
            <div className="tools">
              <button className="link" disabled={!offset} onClick={() => changeHistory(page - 1)}>
                Previous
              </button>
              <span>
                {person.claims.length
                  ? offset + 1 + '–' + (offset + person.claims.length) + ' of ' + historyTotal
                  : 'No more claims'}
              </span>
              <button
                className="link"
                disabled={offset + registryPageSize >= historyTotal}
                onClick={() => changeHistory(page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
