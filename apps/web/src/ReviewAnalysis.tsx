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

export function ReviewAnalysis({ reasons, policy = false }: { reasons:string[]; policy?:boolean }) {
  const primary = reasons.filter(r => r !== 'PRICING_REQUIRED');
  if (import.meta.env.VITE_CLAIMS_AI_LAB !== 'on' || location.origin !== 'http://127.0.0.1:4311' ||
      primary.length !== 1 || !Object.hasOwn(examples, primary[0]!)) return null;
  const topic = policy && primary[0] === 'ZERO_PAY_REVIEW' ? 'ZERO_POLICY' : primary[0]!;
  return <Analysis key={topic} topic={topic as keyof typeof examples} />;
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
    <strong>{answer ? answer.provider + ' · Synthetic example' : 'Optional second opinion'}</strong>
    {!answer ? <>
      <p>The model will analyze a fictional example of this issue. The claim and your notes stay here.</p>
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
