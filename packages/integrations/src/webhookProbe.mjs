import assert from 'node:assert/strict';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// Disposable callback protocol. No listener, partner credentials or durable inbox.
// The clock window and signature framing are test fixtures only.
export function webhookProbe(flow, path, id, bytes) {
  const key = randomBytes(32);
  const now = Date.now();
  const signature = (route, eventId, timestamp, body) =>
    createHmac('sha256', key)
      .update(JSON.stringify([flow, route, eventId, timestamp]))
      .update(body)
      .digest();
  const received = new Map();
  function receive({ route, eventId, timestamp, body, mac }) {
    if (!mac || mac.length !== 32 ||
        !timingSafeEqual(mac, signature(route, eventId, timestamp, body))) return 'invalid';
    if (route !== path) return 'wrong route';
    if (Math.abs(now - timestamp) > 300000) return 'expired';
    const prior = received.get(eventId);
    if (prior) return prior.equals(body) ? 'duplicate' : 'conflict';
    received.set(eventId, Buffer.from(body));
    return 'accepted';
  }
  const event = { route: path, eventId: id, timestamp: now, body: bytes,
    mac: signature(path, id, now, bytes) };
  const changed = Buffer.concat([bytes, Buffer.from(' ')]);
  assert.equal(receive({ ...event, mac: undefined }), 'invalid');
  assert.equal(receive({ ...event, body: changed }), 'invalid');
  assert.equal(receive({ ...event, eventId: id + '-other' }), 'invalid');
  const other = path + 'other/';
  assert.equal(receive({ ...event, route: other }), 'invalid');
  assert.equal(receive({ ...event, route: other, mac: signature(other, id, now, bytes) }), 'wrong route');
  for (const timestamp of [now - 300001, now + 300001]) {
    assert.equal(receive({ ...event, timestamp, mac: signature(path, id, timestamp, bytes) }), 'expired');
  }
  assert.equal(received.size, 0);
  assert.equal(receive(event), 'accepted');
  assert.equal(receive(event), 'duplicate');
  assert.equal(receive({ ...event, body: changed, mac: signature(path, id, now, changed) }), 'conflict');
  assert.equal(received.size, 1);
  assert.deepEqual(received.get(id), bytes);
  return received.get(id);
}
