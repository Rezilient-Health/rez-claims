import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ClaimsPatients } from '@rez-claims/contracts';
import { human } from './ReviewReason.js';

export function Patients() {
  const [search, filter] = useState('');
  const [selected, select] = useState('');
  const [page, turn] = useState(0);
  const query = useQuery({
    queryKey: ['operations', 'patients'],
    queryFn: async () => {
      const r = await fetch('/api/patients');
      if (!r.ok) throw Error('REGISTRY_UNAVAILABLE');
      return ClaimsPatients.parse(await r.json());
    },
    retry: false,
    gcTime: 0,
  });
  if (query.isPending) return <p role="status">Loading patient registry…</p>;
  if (query.isError)
    return (
      <p role="alert">
        Cannot verify patient links or enrollment history.{' '}
        <button className="link" onClick={() => query.refetch()}>
          Retry
        </button>
      </p>
    );
  const term = search.trim().toLowerCase();
  const matches = (value: string) => value.toLowerCase().includes(term);
  const people = query.data
    .filter(
      (person) =>
        [person.name ?? '', person.token, person.id].some(matches) ||
        person.claims.some((c) => matches(c.id)),
    )
    .sort(
      (a, b) =>
        Number(!!b.name) - Number(!!a.name) ||
        (b.claims[0]?.receivedAt ?? '').localeCompare(a.claims[0]?.receivedAt ?? ''),
    );
  const person = people.find((p) => p.id === selected) ?? people[0];
  const claims = person?.claims.filter((c) => matches(c.id)) ?? [];
  const rows = claims.length ? claims : (person?.claims ?? []);
  const offset = Math.min(page, Math.max(0, Math.ceil(rows.length / 10) - 1)) * 10;
  return (
    <section className="panel patient-registry" aria-label="Claims patient registry">
      <div className="tools">
        <h2>Claims patient registry</h2>
        <span>Synthetic records</span>
      </div>
      <p>
        Each patient keeps one ID across submissions. Family members can share subscriber coverage.
      </p>
      <div className="registry-fields">
        <label>
          Find a patient or claim
          <input
            type="search"
            placeholder="Name, token or ID"
            value={search}
            onChange={(e) => {
              filter(e.target.value);
              select('');
              turn(0);
            }}
          />
        </label>
        <label>
          Patient record
          <select
            disabled={!people.length}
            value={person?.id ?? ''}
            onChange={(e) => {
              select(e.target.value);
              turn(0);
            }}
          >
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name ?? p.token} · {p.claims.length} {p.claims.length === 1 ? 'claim' : 'claims'}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!person ? (
        <p>No matching patient records.</p>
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
          {!person.coverage.length && (
            <p>No registered enrollment. Coverage on a claim still needs verification.</p>
          )}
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
          <h3>Claim history · {rows.length}</h3>
          {rows.slice(offset, offset + 10).map((c) => (
            <article key={c.id}>
              <strong>
                {c.serviceDate} · {c.type}
              </strong>
              <p>
                {c.batch ? human(c.state) : 'Indexed for review'} · Received{' '}
                {new Date(c.receivedAt).toLocaleDateString()}
              </p>
              <p>
                Submitted payer (837) · {c.submittedPayerId} · Unverified
              </p>
              <p>
                Claim ID
                <br />
                {c.id}
              </p>
              <div>
                {c.batch && (
                  <Link to={'/runs?batch=' + c.batch + '&claim=' + c.id}>Review claim</Link>
                )}
                <Link to={'/demo/intake?receipt=' + c.receipt}>Open receipt</Link>
              </div>
            </article>
          ))}
          {rows.length > 10 && (
            <div className="tools">
              <button className="link" disabled={!offset} onClick={() => turn(offset / 10 - 1)}>
                Previous
              </button>
              <span>
                {offset + 1}–{Math.min(rows.length, offset + 10)} of {rows.length}
              </span>
              <button
                className="link"
                disabled={offset + 10 >= rows.length}
                onClick={() => turn(offset / 10 + 1)}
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
