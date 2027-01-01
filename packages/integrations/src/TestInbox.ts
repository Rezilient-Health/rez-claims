import type { CorrespondenceInbox } from '@rez-claims/domain';

// No network or mailbox credentials. Tests explicitly supply receipt fixtures.
export class TestInbox implements CorrespondenceInbox {
  private cursor=0;
  private readonly events: unknown[];
  constructor(events:unknown[]) { this.events=structuredClone(events); }
  async peek() { return this.events.length ? {cursor:String(this.cursor),data:structuredClone(this.events[0])} : undefined; }
  async acknowledge(cursor:string) {
    if(cursor!==String(this.cursor) || !this.events.length) throw Error('STALE_CURSOR');
    this.events.shift();
    this.cursor++;
  }
}
