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

function RateLab(){
 const [topic,setTopic]=useState('missing');
 const [checked,check]=useState(false);
 const [busy,wait]=useState(false);
 const [results,save]=useState<Record<string,{kind:string;sources:{label:string;fact:string}[];action:string;gaps:string[]}>>({});
 const result=results[topic];
 async function investigate(){
 if(!checked||busy||result)return;
 wait(true);
 try{
 const response=await fetch('http://127.0.0.1:4312/rate',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',body:JSON.stringify({topic}),signal:AbortSignal.timeout(68000)});
 if(!response.ok)throw Error();
 const answer=await response.json();
 if(!['HUMAN_REVIEW','INSUFFICIENT','MANUAL'].includes(answer.kind)||typeof answer.action!=='string'||!Array.isArray(answer.sources)||!Array.isArray(answer.gaps)||!answer.gaps.every((s:unknown)=>typeof s==='string')||!answer.sources.every((s:{label:string;fact:string})=>typeof s?.label==='string'&&typeof s?.fact==='string'))throw Error();
 save({...results,[topic]:answer});
 }catch{
 save({...results,[topic]:{kind:'MANUAL',sources:[],gaps:[],action:'Comparison unavailable. Pricing must check the written terms manually.'}});
 }finally{wait(false);}
 }
 return <section className="schedule-inbox model-review" aria-label="Pricing investigation">
 <h3>Pricing investigation</h3>
 <label>Fictional fee schedule question<select disabled={busy} value={topic} onChange={e=>{setTopic(e.target.value);check(false)}}>
 <option value="missing">Missing modifier rate</option><option value="signed">Dated service amendment</option><option value="competing">Competing entries</option></select></label>
 <p>{topic!=='competing'?'A lab service includes a modifier. Check whether the written terms cover that combination.':'Two rates match at the same priority. Check for written precedence.'}</p>
 {result?<div aria-live="polite">
 <b>{result.kind==='HUMAN_REVIEW'?'Amendment ready for review':result.kind==='INSUFFICIENT'?'Insufficient evidence':'Manual review needed'} · Pricing</b>
 {result.sources.map(s=><p key={s.label}><strong>{s.label}</strong> · {s.fact}</p>)}
 {result.gaps.length>0&&<p>Missing authority · {result.gaps.join(', ')}</p>}
 <p>{result.action}</p>
 </div>:<>
 <label className="schedule-check"><input type="checkbox" disabled={busy} checked={checked} onChange={e=>check(e.target.checked)}/>I reviewed the fictional scenario.</label>
 <button type="button" className="claim-button" disabled={!checked||busy} onClick={investigate}>{busy?'Comparing…':'Investigate schedule evidence'}</button>
 </>}
 </section>
}
