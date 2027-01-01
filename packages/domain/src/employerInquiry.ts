// Inputs come from employee grants, verified callback records and the current
// claim projection. Never accept a queue owner or caller scope from the browser.
type Scope = { organization:string; group:string };
type Owner = 'Operations'|'Integration'|'Benefits'|'Claims Review'|'Finance';
export type InquiryClaim = Scope & {
  id:string; receipt:string; revision:number; reference:string; owner:Owner|null;
};
type Inquiry = Scope & { id:string; claim:string; receipt:string; opened:string };
type Access = { grants:readonly Scope[]; verifiedCaller:Scope|null };
const same=(a:Scope,b:Scope)=>a.group===b.group && a.organization===b.organization;
const valid=(s:string)=>!!s && s===s.trim();

export function routeEmployerInquiry(access:Access, lookup:{reference:string; receipt?:string},
  claims:readonly InquiryClaim[], open:readonly Inquiry[]) {
  const scope=access.verifiedCaller;
  if (!scope || !valid(scope.organization) || !valid(scope.group) || !access.grants.some(s=>same(s,scope)))
    return {action:'VERIFY_CALLER',owner:'Operations'} as const;
  const matches=claims.filter(c=>same(c,scope) && c.reference===lookup.reference &&
    (lookup.receipt===undefined || c.receipt===lookup.receipt));
  const row=matches[0];
  if (!valid(lookup.reference) || matches.length!==1 || !row || !valid(row.id) || !valid(row.receipt))
    return {action:'VERIFY_RECEIPT',owner:'Operations'} as const;
  const existing=open.filter(i=>i.claim===row.id);
  const prior=existing[0];
  if (existing.length>1 || (prior && (!same(prior,scope) || prior.receipt!==row.receipt)))
    return {action:'VERIFY_HISTORY',owner:'Operations'} as const;
  const link={claim:row.id,receipt:row.receipt,revision:row.revision,owner:row.owner??'Operations'};
  return prior ? {...link,action:'FOLLOW_UP',inquiry:prior.id,opened:prior.opened} as const :
    {...link,action:'OPEN'} as const;
}

export type RejectedItem=Scope & {
  partner:string; receipt:string; level:'INTERCHANGE'|'GROUP'|'TRANSACTION'|'CLAIM';
  // Use the archived envelope position. Control numbers may repeat.
  position:string; reason:string; claim:string|null; acknowledgment:string|null;
};

export function rejectionReport(grants:readonly Scope[],items:readonly RejectedItem[]) {
  const groups=new Map<string,{scope:Omit<RejectedItem,'claim'|'acknowledgment'>;
    claims:Set<string>; acknowledgments:Set<string>; incomplete:boolean}>();
  for (const {claim,acknowledgment,...scope} of items) {
    if (!grants.some(g=>same(g,scope)) || !valid(scope.organization) || !valid(scope.group)) continue;
    const fields=[scope.organization,scope.group,scope.partner,scope.receipt,scope.level,scope.position,scope.reason];
    if (!fields.every(valid)) throw Error('INCOMPLETE_REJECTION_SCOPE');
    const key=JSON.stringify(fields);
    const group=groups.get(key)??{scope,claims:new Set<string>(),acknowledgments:new Set<string>(),incomplete:false};
    if (claim && valid(claim)) group.claims.add(claim);
    else if (scope.level==='CLAIM') group.incomplete=true;
    if (acknowledgment && valid(acknowledgment)) group.acknowledgments.add(acknowledgment);
    else group.incomplete=true;
    groups.set(key,group);
  }
  return Array.from(groups.values(),g=>({...g.scope,claims:[...g.claims].sort(),
    acknowledgments:[...g.acknowledgments].sort(),requiresReview:g.incomplete}));
}
