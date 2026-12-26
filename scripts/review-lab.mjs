import {rateCases,investigateRate} from './analysis/rate-lab.mjs';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { analyze, validate, version } from './analysis/framework.mjs';
import { codex } from './analysis/codex.mjs';
import cases from '../apps/web/src/reviewCases.json' with { type:'json' };

const origin = 'http://127.0.0.1:4311';
const file = '.local/ai-review/events.jsonl';
function record(event) {
  mkdirSync('.local/ai-review', {recursive:true, mode:0o700});
  appendFileSync(file, JSON.stringify({at:new Date().toISOString(), version, ...event}) + '\n', {mode:0o600});
}
export function reviewLab(provider, log = record) {
  const name = provider.name;
  if (!/^[a-zA-Z0-9 ._-]{1,32}$/.test(name)) throw Error('invalid_provider');
  const pending = new Map();
  let busy = false;
  let next = 0;
  return createServer(async (req, res) => {
    const send = (status, body = {}) => {
      res.writeHead(status, {'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify(body));
    };
    if (req.headers.host !== '127.0.0.1:' + req.socket.localPort ||
        req.headers.origin !== origin || !['/analyze','/feedback','/rate'].includes(req.url)) return send(403);
    res.setHeader('Access-Control-Allow-Origin', origin);
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST');
      res.setHeader('Access-Control-Allow-Headers', 'content-type');
      return send(204);
    }
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return send(403);
    let input;
    try {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 128) return send(413);
      }
      input = JSON.parse(raw);
      if (!input || typeof input !== 'object' || Array.isArray(input)) return send(400);
    } catch { return send(400); }
    const now = Date.now();
    for (const [id, expires] of pending) if (expires <= now) pending.delete(id);
    if (req.url === '/feedback') {
      const {id, rating} = input;
      if (Object.keys(input).length !== 2 || !pending.has(id) ||
          !['HELPFUL','WRONG_CHECK','MISSING_CONTEXT'].includes(rating)) return send(400);
      try {
        log({id, rating});
        pending.delete(id);
        return send(200, {saved:true});
      } catch { return send(503); }
    }
    const rate=req.url==='/rate';
    const {topic} = input;
    if (Object.keys(input).length !== 1 || typeof topic !== 'string' || !Object.hasOwn(rate?rateCases:cases, topic))
      return send(400);
    if (busy || now < next) return send(429);
    busy = true;
    next = now + 5000;
    const id = randomUUID();
    const controller = new AbortController();
    const cancel = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', cancel);
    if (res.destroyed) cancel();
    try {
      if(rate){
        const result=await investigateRate(topic,provider,undefined,controller.signal);
        controller.signal.throwIfAborted();
        log({id,provider:name,topic:'rate/'+topic,kind:result.kind,elapsedMs:Date.now()-now});
        return send(200,result);
      }
      const result = await analyze(topic, provider, undefined, controller.signal);
      controller.signal.throwIfAborted();
      log({id, provider:name, topic, result, elapsedMs:Date.now()-now});
      pending.set(id, Date.now()+1800000);
      return send(200, {id, topic, result, version, provider:name});
    } catch {
      const canceled = controller.signal.aborted;
      try {
        log({id, provider:name, topic:rate ? 'rate/'+topic : topic,
          ...(canceled ? {canceled:true} : {unavailable:true}), elapsedMs:Date.now()-now});
      } catch { /* fail closed */ }
      if (canceled) return;
      return send(503);
    } finally { res.off('close', cancel); busy = false; }
  });
}

export function summarize(events) {
  const rows = new Map();
  const analyses = new Map();
  for (const event of events) {
    if (event.canceled || event.version !== version) continue;
    if (event.rating) {
      const row = analyses.get(event.id);
      if (row && ['HELPFUL','WRONG_CHECK','MISSING_CONTEXT'].includes(event.rating)) {
        row[event.rating]++;
        row.unrated--;
        analyses.delete(event.id);
      }
      continue;
    }
    if (!Object.hasOwn(cases, event.topic)) continue;
    const key = event.provider + ' / ' + event.topic + ' / ' + (event.unavailable ? 'unavailable' : validate(event.topic,event.result).check);
    if (!rows.has(key)) rows.set(key, {example:key, runs:0, unavailable:0, unrated:0,
      HELPFUL:0, WRONG_CHECK:0, MISSING_CONTEXT:0});
    const row = rows.get(key);
    row.runs++;
    if (event.unavailable) row.unavailable++;
    else { row.unrated++; analyses.set(event.id,row); }
  }
  return [...rows.values()];
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--report')) {
    try {
      console.table(summarize(readFileSync(file,'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))));
    } catch (error) {
      if (error.code === 'ENOENT') console.log('No analysis recorded yet.');
      else { console.error('Review events need verification.'); process.exitCode = 1; }
    }
  } else {
    reviewLab(codex).listen(4312, '127.0.0.1', () => console.log('Synthetic review lab ready on loopback. Stop with Ctrl+C.'));
  }
}
