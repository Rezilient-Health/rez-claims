import ssh from 'ssh2';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
const { STATUS_CODE: code, OPEN_MODE: mode } = ssh.utils.sftp;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const name = /^[a-zA-Z0-9_-]{1,120}\.json$/;
const limit = 1024 * 1024;

// In-memory SFTP subsystem, only the four paths generated for this rehearsal.
function serve(s, dirs, onPublish) {
  const handles = new Map();
  const staged = new Map();
  function open(id, data) {
    const key = randomUUID().slice(0, 16);
    handles.set(key, data);
    s.handle(id, Buffer.from(key));
  }
  const fail = (id) => s.status(id, code.FAILURE);
  function locate(path) {
    const dir = dirs.find((d) => path.startsWith(d.path));
    if (!dir) return null;
    const key = path.slice(dir.path.length);
    return name.test(key) ? { dir, key } : null;
  }
  s.on('OPENDIR', (id, path) => {
    const d = dirs.find((d) => !d.write && d.path === path);
    if (!d) return fail(id);
    open(id, {
      list: [...d.rows].map(([filename, b]) => ({
        filename,
        longname: filename,
        attrs: { size: b.length, mode: 0o100400, mtime: d.time, atime: d.time },
      })),
    });
  });
  s.on('READDIR', (id, h) => {
    const list = handles.get(h.toString())?.list;
    if (!list) return fail(id);
    if (!list.length) return s.status(id, code.EOF);
    s.name(id, list.splice(0));
  });
  s.on('OPEN', (id, path, flags) => {
    if (flags === mode.READ) {
      const f = locate(path);
      if (f?.dir.dropOnly) return s.status(id, code.PERMISSION_DENIED);
      const bytes = f?.dir.rows.get(f.key);
      if (!bytes) return s.status(id, code.NO_SUCH_FILE);
      return open(id, { bytes });
    }
    const f = locate(path.slice(0, -5));
    if (
      !(flags & mode.EXCL) ||
      !(flags & mode.WRITE) ||
      !path.endsWith('.part') ||
      !f?.dir.write ||
      staged.has(path)
    )
      return fail(id);
    open(id, { path, bytes: Buffer.alloc(0) });
  });
  s.on('READ', (id, h, offset, len) => {
    const entry = handles.get(h.toString());
    if (!entry?.bytes || entry.path) return fail(id);
    if (offset >= entry.bytes.length) return s.status(id, code.EOF);
    s.data(id, entry.bytes.subarray(offset, offset + len));
  });
  s.on('WRITE', (id, h, offset, bytes) => {
    const entry = handles.get(h.toString());
    if (!entry?.path || entry.bytes.length !== offset || offset + bytes.length > limit)
      return fail(id);
    entry.bytes = Buffer.concat([entry.bytes, bytes]);
    s.status(id, code.OK);
  });
  s.on('CLOSE', (id, h) => {
    const entry = handles.get(h.toString());
    if (!entry) return fail(id);
    if (entry.path) staged.set(entry.path, entry.bytes);
    handles.delete(h.toString());
    s.status(id, code.OK);
  });
  s.on('RENAME', (id, from, to) => {
    const f = locate(to);
    const bytes = staged.get(from);
    if (!bytes || !f?.dir.write || f.dir.rows.has(f.key) || !from.startsWith(f.dir.path))
      return fail(id);
    f.dir.rows.set(f.key, bytes);
    staged.delete(from);
    onPublish(to, bytes);
    s.status(id, code.OK);
  });
}
// Validate generated fixture material before starting a server. Never replace a supplied identity.
function temporaryKey() {
  for (let attempt = 0; attempt < 5; attempt++) {
    const pair = ssh.utils.generateKeyPairSync('ed25519');
    const priv = ssh.utils.parseKey(pair.private);
    const pub = ssh.utils.parseKey(pair.public);
    if (priv instanceof Error || pub instanceof Error) continue;
    if (priv.getPublicSSH().equals(pub.getPublicSSH())) return pair;
  }
  throw Error('SYNTHETIC_KEY_GENERATION_FAILED');
}

export async function sftpLab(paths, sources, responses, onPublish) {
  const time = Math.floor(Date.now() / 1000);
  const dirs = Object.entries(paths).map(([flow, path]) => ({
    path,
    time,
    write: ['outbound', 'remit'].includes(flow),
    rows: flow === 'response' ? responses : new Map(),
  }));
  // Lab-only manifest captured at atomic publication. SFTP metadata alone
  // cannot distinguish equal-length replacements in the same second.
  const published = new Map();
  const host = temporaryKey();
  const user = temporaryKey();
  const partner = temporaryKey();
  const keys = new Map([
    ['synthetic', ssh.utils.parseKey(user.public)],
    ['partner', ssh.utils.parseKey(partner.public)],
  ]);
  const external = dirs.map((d) => ({ ...d, write: !d.write, dropOnly: !d.write }));
  const pin = hash(ssh.utils.parseKey(host.public).getPublicSSH());
  const server = new ssh.Server({ hostKeys: [host.private] }, (client) => {
    client.on('error', () => client.end());
    let externalSession = false;
    client.on('authentication', (ctx) => {
      const allowed = keys.get(ctx.username);
      if (
        ctx.method === 'publickey' &&
        allowed &&
        ctx.key.data.equals(allowed.getPublicSSH()) &&
        (!ctx.signature || allowed.verify(ctx.blob, ctx.signature, ctx.hashAlgo) === true)
      ) {
        externalSession = ctx.username === 'partner';
        return ctx.accept();
      }
      ctx.reject(['publickey']);
    });
    client.on('ready', () =>
      client.on('session', (accept) =>
        accept().on('sftp', (start) =>
          serve(start(), externalSession ? external : dirs, (path, bytes) => {
            published.set(path, hash(bytes));
            if (!externalSession) onPublish(path, bytes);
          }),
        ),
      ),
    );
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  async function connect(expected, privateKey, username = 'synthetic') {
    const client = new ssh.Client();
    try {
      const ready = once(client, 'ready');
      client.connect({
        host: '127.0.0.1',
        port: server.address().port,
        username,
        privateKey,
        hostHash: 'sha256',
        hostVerifier: (value) => value === expected,
        readyTimeout: 5000,
      });
      await ready;
      const s = await promisify(client.sftp.bind(client))();
      return { s, client };
    } catch (error) {
      client.destroy();
      throw error;
    }
  }
  let outside, inside;
  try {
    await assert.rejects(connect('0'.repeat(64), user.private), /Host denied|verification failed/i);
    await assert.rejects(connect(pin, temporaryKey().private), /authentication methods failed/i);
    await assert.rejects(
      connect(pin, partner.private, 'synthetic'),
      /authentication methods failed/i,
    );
    inside = await connect(pin, user.private);
    const { s, client } = inside;
    outside = await connect(pin, partner.private, 'partner');
    const call = (method, ...args) => promisify(outside.s[method].bind(outside.s))(...args);
    const drop = async (dir, key, bytes) => {
      const part = dir + randomUUID() + '.json.part';
      await call('writeFile', part, bytes, { flag: 'wx' });
      await call('rename', part, dir + key);
    };
    for (const [key, bytes] of sources) await drop(paths.inbound, key, bytes);
    const first = sources.keys().next().value;
    await assert.rejects(call('readdir', paths.inbound));
    await assert.rejects(call('open', paths.inbound + first, 'r'));
    await assert.rejects(drop(paths.inbound, first, Buffer.from('conflict')));
    for (const dir of [
      paths.outbound,
      paths.remit,
      'rez-claims-demo/archive/',
      'rez-claims-demo/other/inbound/',
    ]) {
      await assert.rejects(drop(dir, 'forbidden.json', Buffer.from('forbidden')));
    }
    for (const dir of ['rez-claims-demo/archive/', 'rez-claims-demo/other/outbound/'])
      await assert.rejects(call('readdir', dir));
    return {
      async pickup(documentId, response = '999_ACCEPTED') {
        if (!['999_ACCEPTED', '999_REJECTED', 'TA1_REJECTED'].includes(response))
          throw Error('INVALID_LAB_RESPONSE');
        const key = documentId + '.json';
        const read = exchange(outside.s, paths, null, paths.remit, published);
        const rows = await read.listInbound();
        assert.ok(rows.some((row) => row.key === key));
        const bytes = await read.readInbound(key);
        const remit = JSON.parse(bytes);
        assert.equal(remit.documentId, documentId);
        await drop(
          paths.response,
          key,
          Buffer.from(
            JSON.stringify({
              synthetic: true,
              documentId,
              trace: remit.trace,
              sha256: hash(bytes),
              response,
            }),
          ),
        );
        await assert.rejects(call('open', paths.response + key, 'r'));
        return remit;
      },
      exchange: (archive, inbound = paths.inbound) =>
        exchange(s, paths, archive, inbound, published),
      close() {
        outside.client.end();
        client.end();
        server.close();
      },
    };
  } catch (error) {
    outside?.client.end();
    inside?.client.end();
    server.close();
    throw error;
  }
}

function exchange(s, paths, archive, inbound, published) {
  const call = (method, ...args) => promisify(s[method].bind(s))(...args);
  const read = async (path) => {
    const handle = await call('open', path, 'r');
    try {
      const chunks = [];
      let offset = 0;
      while (offset <= limit) {
        const buf = Buffer.alloc(16384);
        const count = await call('read', handle, buf, 0, buf.length, offset);
        if (!count) return Buffer.concat(chunks);
        chunks.push(buf.subarray(0, count));
        offset += count;
      }
      throw Error('SFTP_SIZE_LIMIT');
    } finally {
      await call('close', handle);
    }
  };
  const listed = new Map();
  return {
    async listInbound() {
      listed.clear();
      const rows = await call('readdir', inbound);
      const next = new Map();
      const items = rows.map(({ filename: key, attrs }) => {
        const revision = published.get(inbound + key);
        if (
          !name.test(key) ||
          next.has(key) ||
          !revision ||
          !attrs.isFile() ||
          !Number.isSafeInteger(attrs.size) ||
          attrs.size < 0 ||
          attrs.size > limit ||
          !Number.isSafeInteger(attrs.mtime) ||
          attrs.mtime < 0
        )
          throw Error('SFTP_INVALID_ITEM');
        next.set(key, { size: attrs.size, revision });
        return { key, size: attrs.size, modifiedAt: new Date(attrs.mtime * 1000), revision };
      });
      for (const [key, item] of next) listed.set(key, item);
      return items;
    },
    async readInbound(key, revision) {
      const item = listed.get(key);
      if (!item) throw Error('SFTP_UNLISTED');
      if (revision !== undefined && revision !== item.revision) throw Error('SFTP_SOURCE_CHANGED');
      const bytes = await read(inbound + key);
      if (bytes.length !== item.size) throw Error('SFTP_SIZE_CHANGED');
      if (hash(bytes) !== item.revision) throw Error('SFTP_SOURCE_CHANGED');
      return bytes;
    },
    archive: (key, bytes) => archive.archive(key, bytes),
    async publishOutbound(key, input, kind) {
      if (!name.test(key) || !input.length || input.length > limit)
        throw Error('SFTP_INVALID_OUTPUT');
      const bytes = Buffer.from(input);
      const dir = kind === '835' ? paths.remit : paths.outbound;
      const part = dir + randomUUID() + '.json.part';
      const handle = await call('open', part, 'wx');
      try {
        await call('write', handle, bytes, 0, bytes.length, 0);
      } finally {
        await call('close', handle);
      }
      try {
        await call('rename', part, dir + key);
      } catch {
        // Only a byte-identical previously published file can confirm a replay.
      }
      if (!(await read(dir + key)).equals(bytes)) throw Error('SFTP_OUTPUT_CONFLICT');
      return { key, size: bytes.length, sha256: hash(bytes) };
    },
  };
}
