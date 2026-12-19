import { createHash } from 'node:crypto';
import type { ClaimFileExchangePort, InboundObject } from '@rez-claims/domain';

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
type Paths = Record<'inbound' | 'outbound' | 'remit', string>;
const filename = /^[a-zA-Z0-9_-]{1,120}\.json$/;
const limit = 1024 * 1024;

async function read(response: Response) {
  if (response.status !== 200 || !response.body) throw Error('API_READ_FAILED');
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.length;
    if (size > limit) {
      await reader.cancel();
      throw Error('API_SIZE_LIMIT');
    }
    parts.push(chunk.value);
  }
  return Buffer.concat(parts);
}

// The test partner has no access to the independent archive.
export class SyntheticApiExchange implements ClaimFileExchangePort {
  private readonly paths: Paths;
  private listed = new Map<string, InboundObject>();
  constructor(
    paths: Paths,
    private readonly port: number,
    private readonly token: string,
    private readonly storage: Pick<ClaimFileExchangePort, 'archive'>,
    private readonly send: typeof fetch = fetch,
  ) {
    const dirs = [paths.inbound, paths.outbound, paths.remit];
    if (
      !Number.isInteger(port) ||
      port < 1024 ||
      port > 65535 ||
      !/^[a-f0-9]{64}$/.test(token) ||
      dirs.some(
        (path, i) =>
          !/^rez-claims-demo\/(?:[a-z0-9_-]+\/){1,8}$/.test(path) ||
          dirs.some((other, j) => i !== j && path.startsWith(other)),
      )
    )
      throw Error('INVALID_TEST_EXCHANGE');
    this.paths = { ...paths };
  }
  private request(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    headers.set('Authorization', 'Bearer ' + this.token);
    return this.send('http://127.0.0.1:' + this.port + '/' + path, {
      ...init,
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
  }
  async listInbound() {
    this.listed.clear();
    const rows = JSON.parse((await read(await this.request(this.paths.inbound))).toString());
    if (!Array.isArray(rows)) throw Error('INVALID_API_LIST');
    const next = new Map<string, InboundObject>();
    for (const row of rows) {
      const { key, size, revision, modifiedAt } = row;
      if (
        typeof key !== 'string' ||
        !filename.test(key) ||
        next.has(key) ||
        !Number.isSafeInteger(size) ||
        size <= 0 ||
        size > limit ||
        typeof revision !== 'string' ||
        !/^[a-f0-9]{64}$/.test(revision) ||
        typeof modifiedAt !== 'string' ||
        !Number.isFinite(Date.parse(modifiedAt))
      )
        throw Error('INVALID_API_ITEM');
      next.set(key, { key, size, revision, modifiedAt: new Date(modifiedAt) });
    }
    this.listed = next;
    return Array.from(next.values(), (row) => ({ ...row }));
  }
  async readInbound(key: string, revision?: string) {
    const item = this.listed.get(key);
    if (!item) throw Error('API_UNLISTED');
    if (revision !== undefined && item.revision !== revision) throw Error('API_SOURCE_CHANGED');
    const bytes = await read(
      await this.request(this.paths.inbound + key, {
        headers: { 'If-Match': '"' + item.revision + '"' },
      }),
    );
    if (bytes.length !== item.size || digest(bytes) !== item.revision)
      throw Error('API_SOURCE_CHANGED');
    return bytes;
  }
  archive(key: string, bytes: Uint8Array) {
    return this.storage.archive(key, bytes);
  }
  async publishOutbound(key: string, input: Uint8Array, kind?: string) {
    if (!filename.test(key) || !input.length || input.length > limit)
      throw Error('INVALID_API_OUTPUT');
    const bytes = Buffer.from(input);
    const path = (kind === '835' ? this.paths.remit : this.paths.outbound) + key;
    const sha256 = digest(bytes);
    // A failed PUT can still mean the receiver committed the file. Never overwrite it.
    const result = await this.request(path, {
      method: 'PUT',
      headers: { 'If-None-Match': '*', 'Content-Type': 'application/json' },
      body: bytes,
    }).catch(() => null);
    if (result && ![201, 412].includes(result.status)) throw Error('API_PUBLISH_FAILED');
    const stored = await read(await this.request(path));
    if (!stored.equals(bytes)) throw Error('API_OUTPUT_CONFLICT');
    return { key, sha256, size: bytes.length };
  }
}
