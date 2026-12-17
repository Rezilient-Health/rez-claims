import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SyntheticApiExchange } from '@rez-claims/integrations';

const paths = {
  inbound: 'rez-claims-demo/in/',
  outbound: 'rez-claims-demo/out/',
  remit: 'rez-claims-demo/remit/',
};
const adapter = (send: typeof fetch, dirs = paths) =>
  new SyntheticApiExchange(
    dirs,
    12345,
    'a'.repeat(64),
    {
      archive: async () => {
        throw Error('unexpected archive');
      },
    },
    send,
  );

test('rejects ambiguous or escaping paths, unlisted names, inconsistent listings and changed bytes', async () => {
  for (const inbound of ['../', 'rez-claims-demo/out/nested/', paths.remit])
    assert.throws(() => adapter(fetch, { ...paths, inbound }), /INVALID_TEST/);
  const item = {
    key: 'claim.json',
    revision: 'a'.repeat(64),
    modifiedAt: new Date().toISOString(),
    size: 3,
  };
  let rows = [item];
  const api = adapter(async (url, init) => {
    assert.equal(init?.redirect, 'error');
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer ' + 'a'.repeat(64));
    return String(url).endsWith('/') ? Response.json(rows) : new Response('bad');
  });
  await assert.rejects(api.readInbound(item.key), /UNLISTED/);
  await api.listInbound();
  await assert.rejects(api.readInbound(item.key), /SOURCE_CHANGED/);
  for (rows of [[item, item], [{ ...item, key: '../claim.json' }], [{ ...item, size: 2 ** 22 }]]) {
    await assert.rejects(api.listInbound(), /INVALID_API_ITEM/);
    await assert.rejects(api.readInbound(item.key), /UNLISTED/);
  }
});

test('an existing file must match exactly and a failed authorization never confirms delivery', async () => {
  let code = 412;
  const api = adapter(async (_, init) => {
    if (init?.method === 'PUT') {
      assert.equal(new Headers(init.headers).get('If-None-Match'), '*');
      return new Response(null, { status: code });
    }
    return new Response('same');
  });
  const send = (body: string) => api.publishOutbound('reply.json', Buffer.from(body));
  assert.equal((await send('same')).size, 4);
  await assert.rejects(send('diff'), /OUTPUT_CONFLICT/);
  code = 403;
  await assert.rejects(send('same'), /PUBLISH_FAILED/);
});
