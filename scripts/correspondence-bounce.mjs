import {TestMailbox} from '@rez-claims/contracts';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '../packages/db/dist/generated/prisma/client.js';
import {claimsAdapter} from '../packages/db/dist/claimsAdapter.js';
import {contactViews,receiveContact,receiptQueue,reviewReceipt} from '../packages/db/dist/correspondence.js';

// Exercise a terminal delivery failure on the actual submitted message in a
// disposable lab transaction. Roll back this branch before testing delivery.
export async function checkBounce(url,p,source,mailbox,receipt,employee) {
  const db=new PrismaClient({adapter:claimsAdapter(url)});
  const rollback=new Error('BOUNCE_BRANCH_CHECKED');
  try {
    await assert.rejects(db.$transaction(async tx=>{
      const {requestId,revision,line,correction}=source;
      const [{responses}]=await tx.$queryRaw`SELECT count(*)::integer AS responses FROM local_coding_events WHERE request_id=${requestId}::uuid`;
      const views=()=>contactViews(tx,p,[{requestId,line,revision,correction,responses}],TestMailbox.parse(mailbox),1);
      const receive=async event=>receiveContact(tx,p,mailbox.mailbox,await views(),event);
      const bounce={...receipt,eventId:randomUUID(),kind:'BOUNCED'};
      assert.equal(await receive(bounce),'BOUNCED');
      assert.equal(await receive(bounce),'DUPLICATE');
      const [row]=await receiptQueue(tx,p);
      assert.equal(row.message,receipt.messageId);
      assert.deepEqual(await receiptQueue(tx,{...p,group:'FOREIGN'}),[]);
      const cmd={receipt:row.receipt,sequence:0,revision:p.revision,action:'REVIEW_RECEIPT',
        confirmed:true,decision:'SECURE_FOLLOWUP',reference:'SYN-RECOVERED'};
      await reviewReceipt(tx,p,employee,cmd);
      assert.deepEqual(await receiptQueue(tx,p),[]);
      await assert.rejects(reviewReceipt(tx,p,employee,cmd),/STALE_REVIEW/);
      const contact=(await views())[0].view.contact;
      assert.equal(contact.secureFollowup,cmd.reference);
      assert.equal(contact.delivery,'BOUNCED');
      assert.equal(contact.state,'SUBMITTED');
      assert.equal(await receive(receipt),'OUT_OF_ORDER');
      throw rollback;
    }),error=>error===rollback);
  } finally { await db.$disconnect(); }
}
