import type { ContactReceipt } from '@rez-claims/contracts';

// Pull one envelope, committing the cursor only after durable disposition.
export interface CorrespondenceInbox {
  peek():Promise<{cursor:string; data:unknown} | undefined>;
  acknowledge(cursor:string):Promise<void>;
}
export async function collectReceipt(inbox: CorrespondenceInbox, store:(event:unknown)=>Promise<string>) {
  const event=await inbox.peek();
  if(event===undefined) return;
  const outcome=await store(event.data);
  await inbox.acknowledge(event.cursor);
  return outcome;
}
export function receiptTransition(last:ContactReceipt['kind']|null,next:ContactReceipt['kind']) {
  switch(last) {
    case null: return next!=='REPLY';
    case 'UNKNOWN': return next==='DELIVERED' || next==='BOUNCED';
    case 'DELIVERED': return next==='REPLY';
    case 'REPLY': return next==='REPLY';
    case 'BOUNCED': return false;
  }
}
