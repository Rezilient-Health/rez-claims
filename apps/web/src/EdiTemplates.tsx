import { ResponsePreview } from './ResponsePreview.js';
import { CertificationPanel } from './CertificationPanel.js';
import { EdiInspector } from './EdiInspector.js';
import { EdiPair } from './EdiPair.js';
import { EdiExamples } from './EdiExamples.js';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  intakePolicy, intakeResponses, responseIssuers, type Overview, blankEdiProfile, ediGuides, ediKey, EdiLibrary, EdiProfile, EdiVersion, wakeMedDraft,
} from '@rez-claims/contracts';
import { useWorkspaceEvidence, useWorkspaceSubmit } from './commandAccess.js';
import './ediTemplates.css';

const path = '/api/edi-drafts';
const key = ['edi-drafts'];
const names = {
  partner: 'Trading partner', employer: 'Employer group', environment: 'Environment',
  partnerQualifier: 'Partner ISA qualifier', partnerIsa: 'Partner interchange ID', partnerGs: 'Partner application ID',
  rezQualifier: 'Rezilient ISA qualifier', rezIsa: 'Rezilient interchange ID', rezGs: 'Rezilient application ID',
  payerId: 'Payer ID', professional: '837P', institutional: '837I', remittance: '835',
  routeAlias: 'Route alias', transport: 'File transport', ta1: 'TA1 · Interchange',
  syntax: '999 · File syntax', claim: '277CA · Claim status', remitReply: '835 acknowledgment',
  ta1Issuer: 'TA1 issuer', syntaxIssuer: '999 issuer', claimIssuer: '277CA issuer',
  ta1Minutes: 'TA1 window (minutes)', syntaxMinutes: '999 window (minutes)', claimMinutes: '277CA window (minutes)',
  deadline: 'Response window (minutes)', release: '835 release', batching: '835 grouping',
  duplicate: 'Identical file', reused: 'Reused control',
};
type Field = keyof typeof names;
const fields = Object.keys(names) as Field[];
const transactions = ['professional', 'institutional', 'remittance'] as const;
const titles = ['Professional claims', 'Institutional claims', 'Remittance advice'];
const describe = (p: EdiProfile) => [p.partner, p.employer, p.environment].join(' · ');
const value = (v: string | boolean | undefined) => typeof v === 'boolean' ? (v ? 'Included' : 'Excluded') :
  !v || v === 'Confirm' ? 'To confirm' : v;

function download(p: EdiProfile, revision: string) {
  const inbound = p.professional || p.institutional;
  const included = (k: Field) => {
    if (typeof p[k] === 'boolean' || k.endsWith('Issuer') || k.endsWith('Minutes')) return false;
    if (intakeResponses.some(r => r.key === k)) return inbound;
    if (k === 'remitReply' || k === 'release' || k === 'batching') return p.remittance;
    return true;
  };
  const guide = [
    '# ' + p.partner + ' and Rezilient · ' + p.employer,
    '', 'EDI companion guide · ' + revision + ' · ' + p.environment + ' planning only',
    '', 'This draft supplements the applicable X12 implementation guides. It does not authorize an exchange.',
    '', '## X12 5010 transactions', '',
    ...transactions.filter((k) => p[k]).map((k) => {
      const type = names[k] as keyof typeof ediGuides;
      return '- ' + type + ' · ' + p.guides[type] + ' · ' +
        (k === 'remittance' ? 'Rezilient → ' + p.partner : p.partner + ' → Rezilient');
    }),
    '', '## Exchange settings', '',
    ...fields.filter(included)
      .map((k) => '- ' + names[k] + ' — ' + value(p[k])),
    ...intakePolicy(p).filter(r => r.rule !== 'Not requested').map(r => {
      const issuer = r.issuer === 'Trading partner' ? p.partner : value(r.issuer);
      return '- ' + r.label + ' issuer — ' + issuer + ' · Window — ' + (r.window ? r.window + ' minutes' : 'To confirm');
    }),
    '', '## Review before testing', '',
    '- Confirm sender, receiver, payer and payee identifiers for each direction.',
    '- Confirm test and production directories, file naming, encryption and pickup schedules separately.',
    '- Verify response deadlines, rejection handling, retries and duplicate controls.',
    ...(p.professional ? ['- Validate professional claims against the agreed 837P examples.'] : []),
    ...(p.institutional ? ['- Validate institutional claims against the agreed 837I examples.'] : []),
    ...(p.remittance ? ['- Match 835 remittances to claims and payment traces.'] : []),
    '- Record acceptance from both EDI teams and the designated plan and Finance owners.', '',
  ].join('\n');
  const url = URL.createObjectURL(new Blob([guide], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.download = 'edi-' + ediKey(p).replace(/[^a-z0-9]+/g, '-') + '.md';
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function EdiTemplates({ disabled, settings, settingsRevision }: { settings: Overview["settings"]; disabled: boolean; settingsRevision: number }) {
  const { read, confirm } = useWorkspaceEvidence();
  const query = useQuery({
    queryKey: key, retry: false, refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const response = await read(path, { signal });
      if (!response.ok) throw Error();
      const library = EdiLibrary.parse(await response.json());
      await confirm(signal);
      return library;
    },
  });
  return (
    <section className="edi-library panel" aria-label="EDI templates">
      <h2>EDI templates</h2>
      <p>Manage partner requirements separately from active connections. All versions are drafts. Use test identifiers only and keep credentials out of these fields.</p>
      {query.isError ? <div role="alert">Could not load templates. <button className="claim-button" onClick={() => query.refetch()}>Retry</button></div>
        : query.data ? <Editor settings={settings} settingsRevision={settingsRevision} library={query.data} disabled={disabled} /> : <p role="status">Loading templates…</p>}
    </section>
  );
}

function Editor({ library, disabled, settings, settingsRevision }: { settings: Overview["settings"]; library: EdiVersion[]; disabled: boolean; settingsRevision: number }) {
  const client = useQueryClient();
  const submit = useWorkspaceSubmit();
  const latest = new Map<string, EdiVersion>();
  for (const item of library) {
    const id = ediKey(item.profile);
    if ((latest.get(id)?.version ?? 0) < item.version) latest.set(id, item);
  }
  const starter = wakeMedDraft();
  const first = latest.get(ediKey(starter));
  const [base, setBase] = useState<EdiVersion | undefined>(first);
  const [draft, setDraft] = useState(first?.profile ?? starter);
  const [source, setSource] = useState(first?.profile ?? starter);
  const [message, notify] = useState('');
  const [open, expand] = useState(false);
  const [section, changeSection] = useState('Transactions');
  const id = base ? ediKey(base.profile) : '';
  const history = library.filter((v) => ediKey(v.profile) === id).sort((a, b) => b.version - a.version);
  const head = history[0];
  const older = !!(base && head && head.version > base.version);
  const dirty = fields.some((k) => draft[k] !== source[k]);
  const valid = EdiProfile.safeParse(draft);
  const duplicate = !base && latest.has(ediKey(draft));
  const problems = valid.success ? [] : valid.error.issues.map((e) => names[e.path[0] as Field] ?? e.message);
  function load(profile: EdiProfile, revision?: EdiVersion) {
    if (dirty && !window.confirm('Discard unsaved template edits?')) return;
    setBase(revision);
    setSource(profile);
    setDraft(profile);
    notify('');
    changeSection('Transactions');
    expand(true);
  }
  function copy() {
    load({ ...blankEdiProfile(), professional: draft.professional, institutional: draft.institutional,
      remittance: draft.remittance, transport: draft.transport, ta1: draft.ta1, syntax: draft.syntax,
      claim: draft.claim, remitReply: draft.remitReply, batching: draft.batching, release: draft.release,
      duplicate: draft.duplicate, reused: draft.reused });
  }
  const save = useMutation({
    retry: false,
    mutationFn: async () => {
      const response = await submit(path, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
        body: JSON.stringify({ profile: draft, base: base?.version ?? 0 }),
      });
      if (response.status === 409) throw Error('stale');
      if (!response.ok) throw Error();
      return EdiVersion.parse(await response.json());
    },
    onSuccess: (saved) => {
      client.setQueryData<EdiVersion[]>(key, (old) => [saved, ...(old ?? []).filter((v) =>
        ediKey(v.profile) !== ediKey(saved.profile) || v.version !== saved.version)]);
      setDraft(saved.profile);
      setSource(saved.profile);
      setBase(saved);
      notify('Saved draft v' + saved.version + '. Active connections are unchanged.');
    },
    onError: (err) => notify(err.message === 'stale'
      ? 'Another version was saved. Download your edits before reloading the library.'
      : 'The save could not be verified. Download your edits and reload to check the saved versions.'),
  });
  function field(k: Exclude<Field, typeof transactions[number]>, options?: readonly string[]) {
    const locked = !!base && ['partner', 'employer', 'environment'].includes(k);
    const change = (v: string) => {
      notify('');
      const next = { ...draft, [k]: v };
      const response = intakeResponses.find(r => r.key === k);
      if (response && v === 'Not requested') {
        delete next[response.issuer];
        delete next[response.window];
      }
      setDraft(next);
    };
    return (
      <label key={k}>{names[k]}
        {options ? <select aria-label={names[k]} value={draft[k] ?? 'Confirm'} disabled={locked || older} onChange={(e) => change(e.target.value)}>
          {options.map((v) => <option value={v} key={v}>{value(v)}</option>)}
        </select> : <input aria-label={names[k]} value={draft[k] ?? ''} placeholder={k.endsWith('Minutes') && draft.deadline ? 'Default · ' + draft.deadline : 'To confirm'} autoComplete="off"
          readOnly={locked || older} onChange={(e) => change(e.target.value)}
          aria-invalid={problems.includes(names[k])} />}
      </label>
    );
  }
  const ack = ['Confirm', 'Required', 'On error', 'Not requested'];
  const revision = base && !dirty ? 'Draft v' + base.version : 'Unsaved draft';
  return (
    <fieldset disabled={disabled || save.isPending}>
      <div className="edi-bar">
        <label>Partner template
          <select aria-label="Partner template" value={id} onChange={(e) => {
            const item = latest.get(e.target.value);
            load(item?.profile ?? starter, item);
          }}>
            {!base && <option value="">{draft.partner ? describe(draft) : 'New template'}</option>}
            {!latest.has(ediKey(starter)) && (base || ediKey(draft) !== ediKey(starter)) &&
              <option value="starter">FinThrive · WakeMed · Test</option>}
            {[...latest].map(([k, v]) => <option key={k} value={k}>{describe(v.profile)}</option>)}
          </select>
        </label>
        <button className="claim-button" onClick={() => load(blankEdiProfile())}>New template</button>
        <button className="claim-button" onClick={copy}>Copy template</button>
      </div>
      <div className="edi-summary">
        <div><strong>{revision}</strong> · {draft.transport === 'Confirm' ? 'Transport pending' : draft.transport}
          <p>{transactions.filter((k) => draft[k]).map((k) => names[k]).join(' · ') || 'Choose a transaction'}</p>
        </div>
        {!open && <button className="claim-button primary" onClick={() => { expand(true); changeSection('Explore format'); }}>Explore format</button>}
        <button className="claim-button" aria-expanded={open} onClick={() => expand(!open)}>
          {open ? 'Collapse template' : 'Review template'}
        </button>
      </div>
      {open && <>
        {head && <label>Version history
          <select aria-label="Version history" value={base?.version} onChange={(e) => {
            const v = history.find((x) => x.version === Number(e.target.value));
            if (v) load(v.profile, v);
          }}>
            {history.map((v) => <option key={v.version} value={v.version}>
              v{v.version} · {new Date(v.at).toLocaleString()} · {v.author}
            </option>)}
          </select>
        </label>}
        {older && head && base && <div className="edi-summary">
          <div>Earlier draft · Read only
            <p>Changed since this version · {fields.filter((k) => base.profile[k] !== head.profile[k]).map((k) => names[k]).join(', ') || 'No differences'}</p>
          </div>
          <button className="claim-button" onClick={() => {
            setBase(head); setSource(head.profile); notify('Review the restored values before saving a new version.');
          }}>Restore as draft</button>
        </div>}
        <div className="edi-fields">
          {field('partner')}{field('employer')}{field('environment', ['Test', 'Production'])}
        </div>
        <div className="edi-tabs" role="group" aria-label="Template sections">
          {['Explore format', 'Transactions', 'Identifiers', 'Responses', 'Delivery', 'Test routes', 'Compare 835', 'Certification'].map((tab) =>
            <button className="claim-button" key={tab} aria-pressed={section === tab} onClick={() => changeSection(tab)}>{tab}</button>)}
        </div>
        {section === 'Explore format' && <EdiInspector profile={draft} identify={() => changeSection('Identifiers')} />}
        {section === 'Transactions' && <div className="edi-fields">
          {transactions.map((k, i) => (
            <button className="edi-guide" key={k} disabled={older} aria-pressed={draft[k]}
              onClick={() => { notify(''); setDraft({ ...draft, [k]: !draft[k] }); }}>
              <strong>{names[k]} · {draft[k] ? 'Included' : 'Excluded'}</strong>
              <span>{titles[i]} · {k === 'remittance' ? 'Outbound' : 'Inbound'}</span>
              <span>{draft.guides[names[k] as keyof typeof ediGuides]}</span>
            </button>
          ))}
        </div>}
        {section === 'Identifiers' && <>
          <p>Use each party’s interchange and application identifiers for its sending or receiving role. Leave unconfirmed values blank.</p>
          <div className="edi-fields">{field('partnerQualifier')}{field('partnerIsa')}{field('partnerGs')}
            {field('rezQualifier')}{field('rezIsa')}{field('rezGs')}{field('payerId')}</div>
        </>}
        {section === 'Responses' && <>
          <div className="edi-fields">
            {field('deadline')}{field('duplicate', ['Confirm', 'Link and suppress', 'Manual review'])}
            {field('reused', ['Confirm', 'TA1 rejection', 'Manual review'])}
          </div>
          {(draft.professional || draft.institutional) && <div className="edi-ownership">
            <h3>837 acknowledgments</h3>
            <p>Set the issuer from the partner agreement. Leave a window blank to use the default above.</p>
            {intakeResponses.map(r => <div className="edi-fields" key={r.key}>
              {field(r.key, ack)}
              {draft[r.key] !== 'Not requested' && <>
                {field(r.issuer, responseIssuers)}
                {field(r.window)}
              </>}
            </div>)}
          </div>}
          {draft.remittance && <div className="edi-fields">{field('remitReply', ack)}</div>}
          {valid.success && draft.environment === 'Test' && (draft.professional || draft.institutional) &&
            <ResponsePreview profile={valid.data} />}
        </>}
        {section === 'Delivery' && <div className="edi-fields">
          {field('transport', ['Confirm', 'S3', 'SFTP', 'HTTPS'])}{field('routeAlias')}
          {draft.remittance && field('release', ['Confirm', 'Initiation', 'Settlement'])}
          {draft.remittance && field('batching', ['Confirm', 'By payee', 'By payment', 'One claim'])}
        </div>}
        {section === 'Certification' && (base && !dirty && draft.environment==='Test'
          ? <CertificationPanel settings={settings} settingsRevision={settingsRevision} key={JSON.stringify([id,base.version])} draft={base} older={older}/>
          : <p>Save a Test template before recording certification evidence.</p>)}
        {section === 'Compare 835' && <EdiPair key={JSON.stringify(draft)} profile={draft} />}
        {section === 'Test routes' && (valid.success
          ? <EdiExamples key={JSON.stringify(valid.data)} profile={valid.data} />
          : <p>Complete the highlighted fields before testing routes.</p>)}
        {duplicate && <p role="alert">A template already exists for this partner, employer and environment. Select it from the library.</p>}
        {!valid.success && <p role="alert">Check the following fields · {problems.join(', ')}</p>}
        <div className="edi-actions">
          <button className="claim-button primary" disabled={!valid.success || duplicate || older || (!!base && !dirty)}
            onClick={() => save.mutate()}>Save draft</button>
          <button className="claim-button" disabled={!valid.success} onClick={() => valid.success && download(valid.data, revision)}>Download guide</button>
          <button className="claim-button" disabled={!dirty} onClick={() => { setDraft(source); notify(''); }}>Discard edits</button>
          {save.isError && <button className="claim-button" onClick={() => window.location.reload()}>Reload library</button>}
        </div>
        {message && <p role="status">{message}</p>}
      </>}
    </fieldset>
  );
}
