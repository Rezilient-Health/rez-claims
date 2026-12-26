import rateExamples from './rateExamples.json';
import { useEffect, useRef, useState } from 'react';
import examples from './reviewCases.json';
import words from './reviewVocabulary.json';

type Result = {
  id: string;
  provider: string;
  result: { gap:keyof typeof words.gap; check:keyof typeof words.check; process:keyof typeof words.process };
};
const ratings = [
  ['HELPFUL', 'Helpful'], ['WRONG_CHECK','Wrong check'], ['MISSING_CONTEXT','Missing context'],
] as const;

export function ReviewLab() {
  const [topic, choose] = useState<keyof typeof examples>('ZERO_PAY_REVIEW');
  if (import.meta.env.VITE_CLAIMS_AI_LAB !== 'on' ||
      (import.meta.env.VITE_CLAIMS_ASSISTANCE ?? 'on') !== 'on' ||
      location.origin !== 'http://127.0.0.1:4311') return null;
  return <section className="panel">
    <h2>AI review lab</h2>
    <label>Fictional scenario
      <select value={topic} onChange={e => choose(e.target.value as keyof typeof examples)}>
        {Object.entries(examples).map(([key, item]) =>
          <option key={key} value={key}>{item.gap.replaceAll('_', ' ').toLowerCase()}</option>)}
      </select>
    </label>
    <Analysis key={topic} topic={topic} />
    <RateLab />
  </section>;
}

function Analysis({topic}: {topic:keyof typeof examples}) {
  const [answer, setAnswer] = useState<Result>();
  const [status, setStatus] = useState<'ready'|'waiting'|'failed'|'saved'>('ready');
  const active = useRef<AbortController>();
  useEffect(() => () => active.current?.abort(), []);
  async function request(rating?:string) {
    if (active.current || status === 'saved') return;
    const controller = new AbortController();
    active.current = controller;
    setStatus('waiting');
    try {
      const response = await fetch('http://127.0.0.1:4312/' + (rating ? 'feedback' : 'analyze'), {
        method:'POST', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer',
        headers:{'content-type':'application/json'},
        body:JSON.stringify(rating ? {id:answer?.id, rating} : {topic}),
        signal:AbortSignal.any([controller.signal, AbortSignal.timeout(65000)]),
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (rating) {
        if (data.saved !== true) throw Error();
        setStatus('saved');
      } else {
        const expected = examples[topic];
        if (typeof data.provider !== 'string' || !/^[a-zA-Z0-9 ._-]{1,32}$/.test(data.provider) ||
            data.version !== 'claims-review-v1' || data.topic !== topic ||
            typeof data.id !== 'string' || !/^[0-9a-f-]{36}$/.test(data.id) ||
            data.result?.gap !== expected.gap || !expected.checks.includes(data.result.check) ||
            !expected.process.includes(data.result.process)) throw Error();
        setAnswer({id:data.id, provider:data.provider, result:data.result});
        setStatus('ready');
      }
    } catch {
      if (!controller.signal.aborted) setStatus('failed');
    } finally { active.current = undefined; }
  }
  return <section className="model-review" aria-label="AI analysis" aria-live="polite">
    <strong>{answer ? answer.provider + ' · Synthetic example' : 'Test the model'}</strong>
    {!answer ? <>
      <p>{examples[topic].sample}</p>
      <button type="button" className="claim-button" disabled={status === 'waiting'} onClick={() => request()}>
        {status === 'waiting' ? 'Analyzing example…' : 'Run AI analysis'}
      </button>
    </> : <>
      <p>{words.gap[answer.result.gap]}</p>
      <b>Check next</b>
      <p>{words.check[answer.result.check]}</p>
      <details>
        <summary>Example and process feedback</summary>
        <p>{examples[topic].sample}</p>
        <b>Suggested process change</b>
        <p>{words.process[answer.result.process]}</p>
        {status === 'saved' ? <p>Feedback saved locally.</p> : <>
          <p>How useful was this check?</p>
          <div>{ratings.map(([code,label]) =>
            <button key={code} type="button" className="claim-button" disabled={status === 'waiting'}
              onClick={() => request(code)}>{label}</button>)}</div>
        </>}
      </details>
    </>}
    {status === 'failed' && <p role="alert">{answer ? 'Feedback could not be confirmed.' :
      'AI analysis unavailable. Continue with the recorded checks or review manually.'}</p>}
  </section>;
}

type RateTopic = keyof typeof rateExamples;
type RateReview = 'verified' | 'manual' | 'unavailable';

function matchesExample(topic: RateTopic, answer: unknown) {
  if (!answer || typeof answer !== 'object') return false;
  const { sources, expected } = rateExamples[topic];
  const data = answer as Record<string, unknown>;
  const rows = data.sources;
  return Array.isArray(rows) && rows.length === sources.length &&
    sources.every(({slot, label, fact}, i) => rows[i]?.slot === slot &&
      rows[i]?.label === label && rows[i]?.fact === fact) &&
    data.kind === expected.kind && data.action === expected.action &&
    JSON.stringify(data.citations) === JSON.stringify(expected.citations) &&
    JSON.stringify(data.gaps) === JSON.stringify(expected.gaps);
}

function RateLab() {
  const [topic, setTopic] = useState<RateTopic>('missing');
  const [checked, check] = useState(false);
  const [busy, wait] = useState(false);
  const [results, save] = useState<Partial<Record<RateTopic, RateReview>>>({});
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const result = results[topic];
  const { sources, manual, expected } = rateExamples[topic];
  const verified = result === 'verified';

  async function investigate() {
    if (!checked || active.current || result) return;
    const request = new AbortController();
    active.current = request;
    wait(true);
    let status: RateReview = 'unavailable';
    try {
      const response = await fetch('http://127.0.0.1:4312/rate', {
        method: 'POST', headers: {'Content-Type':'application/json'}, credentials:'omit',
        redirect:'error', referrerPolicy:'no-referrer', body: JSON.stringify({topic}),
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(68000)]),
      });
      if (response.ok && matchesExample(topic, await response.json())) status = 'verified';
    } catch {
      // Keep the original fictional evidence available without a recommendation.
    } finally {
      if (!request.signal.aborted) {
        active.current = null;
        save(previous => ({...previous, [topic]: status}));
        wait(false);
      }
    }
  }

  return <section className="schedule-inbox model-review" aria-label="Pricing investigation">
    <h3>Pricing investigation</h3>
    <label>Fictional fee schedule question
      <select disabled={busy} value={topic} onChange={e => {setTopic(e.target.value as RateTopic); check(false)}}>
        <option value="missing">Missing modifier rate</option>
        <option value="signed">Dated service amendment</option>
        <option value="competing">Competing entries</option>
      </select>
    </label>
    <p>{topic !== 'competing' ? 'A lab service includes a modifier. Check whether the written terms cover that combination.' :
      'Two rates match at the same priority. Check for written precedence.'}</p>
    <div aria-live="polite">
      {result && <b>{!verified ? 'Manual review needed' : expected.kind === 'HUMAN_REVIEW' ?
        'Amendment ready for review' : 'Insufficient evidence'} · Pricing</b>}
      {result === 'unavailable' && <p>Comparison unavailable. Review the original evidence below.</p>}
      {sources.map(s => <p key={s.label}><strong>{s.label[0]?.toUpperCase()}{s.label.slice(1)}</strong> · {s.fact}</p>)}
      {verified && <p>Cited evidence · {expected.citations.join(', ')}</p>}
      {verified && expected.gaps.length > 0 && <p>Missing authority · {expected.gaps.join(', ')}</p>}
      {result && <p>{verified ? expected.action : manual}</p>}
    </div>
    {!result && <>
      <label className="schedule-check"><input type="checkbox" disabled={busy} checked={checked}
        onChange={e => check(e.target.checked)}/>I reviewed the fictional scenario.</label>
      <button type="button" className="claim-button" disabled={!checked || busy} onClick={investigate}>
        {busy ? 'Comparing…' : 'Investigate schedule evidence'}
      </button>
      <button type="button" className="claim-button" disabled={!checked} onClick={() => {
        active.current?.abort();
        active.current = null;
        wait(false);
        save(previous => ({...previous, [topic]: 'manual'}));
      }}>Review manually</button>
    </>}
  </section>;
}
