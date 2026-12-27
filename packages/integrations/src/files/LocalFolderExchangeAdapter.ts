import { constants, type BigIntStats } from 'node:fs';
import { link, lstat, mkdir, open, readdir, realpath, unlink } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { isAbsolute, join, resolve } from 'node:path';
import { parseSyntheticObject } from '@rez-claims/domain';
import type { ClaimFileExchangePort, InboundObject, StoredObject } from '@rez-claims/domain';

const areas = ['inbound','archive','outbound','work','quarantine','error'] as const;
type Area = typeof areas[number];
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const intakeRecord = (receipt: string, ordinal: number, revision: number, digest: string, stage: string) =>
  Buffer.from(JSON.stringify({ receipt, ordinal, revision, digest, stage }));
const isCode = (error: unknown, code: string) =>
  error instanceof Error && 'code' in error && error.code === code;

// Exclude access time because a read may change it. The opaque revision
// distinguishes atomic replacements even with the same size and mtime.
function revisionOf(stat: BigIntStats) {
  return createHash('sha256')
    .update([stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/'))
    .digest('hex');
}

function observation(key: string, stat: BigIntStats): InboundObject {
  const size = Number(stat.size);
  if (!Number.isSafeInteger(size) || size < 0) throw Error('INVALID_FILE_SIZE');
  return { key, size, modifiedAt: stat.mtime, revision: revisionOf(stat) };
}

/** Synthetic, single-host adapter. Directory ownership must be exclusive to the developer.
 * Atomic hard-link publication provides no-overwrite behavior; this is not S3 Object Lock.
 * Flat opaque keys only; no recursive directory or symbolic-link traversal.
 */
export class LocalFolderExchangeAdapter implements ClaimFileExchangePort {
  private constructor(private readonly root: string) {}

  static async create(root: string): Promise<LocalFolderExchangeAdapter> {
    try {
      const absolute = resolve(root);
      await mkdir(absolute, { recursive: true, mode: 0o700 });
      if ((await lstat(absolute)).isSymbolicLink()) throw new Error('UNSAFE_LOCAL_ROOT');
      const canonical = await realpath(absolute);
      for (const area of areas) {
        const path = join(canonical, area);
        await mkdir(path, { recursive: true, mode: 0o700 });
        if (!(await lstat(path)).isDirectory() || (await lstat(path)).isSymbolicLink()) {
          throw new Error('UNSAFE_LOCAL_ROOT');
        }
      }
      return new LocalFolderExchangeAdapter(canonical);
    } catch {
      throw new Error('LOCAL_EXCHANGE_UNAVAILABLE');
    }
  }

  private async path(area: Area, key: string): Promise<string> {
    if (isAbsolute(key) || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,119}(?:\.[A-Za-z0-9]{1,8})?$/.test(key)) {
      throw new Error('INVALID_OBJECT_KEY');
    }
    const dir = join(this.root, area);
    const info = await lstat(dir);
    if (!info.isDirectory() || info.isSymbolicLink() || await realpath(dir) !== dir) {
      throw new Error('UNSAFE_LOCAL_DIRECTORY');
    }
    return join(dir, key);
  }

  private async readFile(path: string): Promise<Buffer> {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      if (!(await file.stat()).isFile()) throw new Error('INVALID_FILE_TYPE');
      return await file.readFile();
    } finally { await file.close(); }
  }

  // The rehearsal writer knows its entire batch. Require every expected object
  // and never enumerate or stat unrelated files in the shared fixture folder.
  async listExpectedInbound(keys: readonly string[]): Promise<InboundObject[]> {
    try {
      const objects: InboundObject[] = [];
      for (const key of new Set(keys)) {
        const info = await lstat(await this.path('inbound', key), { bigint: true });
        if (!info.isFile() || info.isSymbolicLink()) throw new Error();
        objects.push(observation(key, info));
      }
      return objects.sort((a, b) => a.key.localeCompare(b.key));
    } catch { throw new Error('LOCAL_LIST_FAILED'); }
  }

  async listInbound(): Promise<InboundObject[]> {
    try {
      const directory = join(this.root, 'inbound');
      await this.path('inbound', 'directory-check');
      const entries = await readdir(directory, { withFileTypes: true });
      const objects: InboundObject[] = [];
      for (const entry of entries) {
        // No raw file names are logged or included in errors.
        if (!entry.isFile()) continue;
        const path = await this.path('inbound', entry.name);
        const stat = await lstat(path, { bigint: true });
        if (!stat.isFile() || stat.isSymbolicLink()) continue;
        objects.push(observation(entry.name, stat));
      }
      return objects.sort((a, b) => a.key.localeCompare(b.key));
    } catch { throw new Error('LOCAL_LIST_FAILED'); }
  }

  async readInbound(key: string, revision?: string): Promise<Uint8Array> {
    try {
      const path = await this.path('inbound', key);
      const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const before = await file.stat({ bigint: true });
        const expected = revision ?? revisionOf(before);
        if (!before.isFile() || revisionOf(before) !== expected) throw Error('INPUT_CHANGED');
        const bytes = await file.readFile();
        // A writer may modify the descriptor or replace the directory entry.
        if (
          BigInt(bytes.length) !== before.size ||
          revisionOf(await file.stat({ bigint: true })) !== expected ||
          revisionOf(await lstat(path, { bigint: true })) !== expected
        ) throw Error('INPUT_CHANGED');
        return bytes;
      } finally { await file.close(); }
    } catch { throw new Error('LOCAL_READ_FAILED'); }
  }

  async readVerifiedArchive(digest:string):Promise<Buffer|null>{
    if(!/^[a-f0-9]{64}$/.test(digest))throw new Error('INVALID_ARCHIVE_DIGEST');
    try{
      const copy=await this.readFile(await this.path('archive',digest+'.bin'));
      if(hash(copy)!==digest)throw new Error();
      return copy;
    }catch(error){
      if(isCode(error,'ENOENT'))return null;
      throw new Error('ARCHIVE_READ_FAILED');
    }
  }

  // Reference and digest must come from an independent Finance grant.
  async readPostingReport(source: string, digest: string): Promise<Buffer> {
    if (!/^SYN-[A-Z0-9-]{1,32}$/.test(source) || !/^[a-f0-9]{64}$/.test(digest))
      throw Error('INVALID_POSTING_REFERENCE');
    const path = await this.path('archive', 'posting-' + source + '.json');
    const bytes = await this.readFile(path).catch(() => null);
    if (!bytes || hash(bytes) !== digest) throw Error('POSTING_ARCHIVE_MISMATCH');
    return bytes;
  }

  // Check only this managed receipt and revision. A damaged record or an
  // inaccessible directory blocks processing until the journal is restored.
  async intakeQuarantined(receipt: string, ordinal: number, revision: number, digest: string) {
    for (const stage of ['SOURCE_CHANGED', 'DUPLICATE', 'REUSED_CONTROL']) {
      const expected = intakeRecord(receipt, ordinal, revision, digest, stage);
      const path = await this.path('quarantine', hash(expected) + '.json');
      try {
        if (!(await this.readFile(path)).equals(expected)) throw Error('INVALID_INTAKE_RECORD');
        return true;
      } catch (error) {
        if (!isCode(error, 'ENOENT')) throw Error('INTAKE_JOURNAL_UNAVAILABLE');
      }
    }
    return false;
  }

  // Private, content-addressed milestones. Never copy source records, partner
  // filenames or error strings into these directories.
  async recordIntakeStage(
    receipt: string, ordinal: number, revision: number, digest: string,
    stage: 'STARTED' | 'PROCESSED' | 'SOURCE_CHANGED' | 'DUPLICATE' | 'REUSED_CONTROL' | 'RETRY',
  ) {
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(receipt) ||
        !Number.isSafeInteger(ordinal) || ordinal < 1 ||
        !Number.isSafeInteger(revision) || revision < 1 || !/^[a-f0-9]{64}$/.test(digest) ||
        !['STARTED','PROCESSED','SOURCE_CHANGED','DUPLICATE','REUSED_CONTROL','RETRY'].includes(stage))
      throw Error('INVALID_INTAKE_STAGE');
    const area = stage === 'RETRY' ? 'error' :
      stage === 'STARTED' || stage === 'PROCESSED' ? 'work' : 'quarantine';
    const data = intakeRecord(receipt, ordinal, revision, digest, stage);
    return this.store(area, hash(data) + '.json', data);
  }

  archive(key: string, bytes: Uint8Array): Promise<StoredObject> {
    return this.store('archive', key, bytes);
  }

  // Only query a journaled key. A missing file is valid before the first delivery.
  async outboundDigest(key: string): Promise<string | null> {
    try {
      const path = await this.path('outbound', key);
      return hash(await this.readFile(path));
    } catch (error) {
      if (isCode(error, 'ENOENT')) return null;
      throw new Error('LOCAL_OUTBOUND_READ_FAILED');
    }
  }

  publishOutbound(key: string, bytes: Uint8Array): Promise<StoredObject> {
    return this.store('outbound', key, bytes);
  }

  // Only for the generator in an isolated local rehearsal. The poller must
  // never see a partial fixture, even when two workers generate the same batch.
  publishFixture(key: string, input: Uint8Array): Promise<StoredObject> {
    return this.store('inbound', key, input);
  }

  // After pickup either private index may be the only surviving evidence.
  // Read both directions and verify each distinct release against its 835.
  async assertTraceAvailable(
    trace: string,
    control: string,
    matchesArchive: (bytes: Uint8Array, control: string, trace: string,
      receipt: Record<string, unknown>) => boolean,
  ) {
    // Snapshot managed files before reading the indexes. Publication always
    // writes both indexes first. A pickup can remove an outbound file at any time.
    const outstanding = new Map<string, string>();
    await this.path('outbound', 'directory-check');
    for (const key of await readdir(join(this.root, 'outbound'))) {
      if (!/^test-[0-9]{9}\.835$/.test(key)) continue;
      const digest = await this.outboundDigest(key);
      if (digest !== null) outstanding.set(key, digest);
    }
    await this.path('archive', 'directory-check');
    const keys = await readdir(join(this.root, 'archive'));
    const byControl = new Map<string, Buffer>();
    const byTrace = new Map<string, Buffer>();
    for (const key of keys) {
      if (!/^(?:approval-[0-9]{9}|trace-[a-f0-9]{64})\.json$/.test(key)) continue;
      let priorControl: string;
      let priorTrace: string;
      try {
        const proof = await this.readFile(await this.path('archive', key));
        const prior = parseSyntheticObject(proof);
        const match = typeof prior.key === 'string' && /^test-([0-9]{9})\.835$/.exec(prior.key);
        if (!match || typeof prior.trace !== 'string' || !/^SYN-[A-Z0-9-]{1,32}$/.test(prior.trace) ||
            typeof prior.digest !== 'string') throw Error('VERIFY_PUBLICATION');
        priorControl = match[1]!;
        priorTrace = prior.trace;
        if (key !== 'approval-' + priorControl + '.json' &&
            key !== 'trace-' + hash(Buffer.from(priorTrace)) + '.json')
          throw Error('VERIFY_PUBLICATION');
        const existing = byControl.get(priorControl) ?? byTrace.get(priorTrace);
        if (existing) {
          if (!existing.equals(proof)) throw Error('VERIFY_PUBLICATION');
          continue;
        }
        const original = await this.readVerifiedArchive(prior.digest);
        if (!original || !matchesArchive(original, priorControl, priorTrace, prior))
          throw Error('VERIFY_PUBLICATION');
        const file = outstanding.get(match[0]);
        if (file !== undefined && file !== prior.digest) throw Error('VERIFY_PUBLICATION');
        outstanding.delete(match[0]);
        byControl.set(priorControl, proof);
        byTrace.set(priorTrace, proof);
      } catch {
        throw Error('VERIFY_PUBLICATION');
      }
      if ((priorTrace === trace) !== (priorControl === control))
        throw Error('OBJECT_CONTENT_CONFLICT');
    }
    if (outstanding.size) throw Error('VERIFY_PUBLICATION');
    // A pickup can remove the last outbound copy. After a partial restore
    // even a clock alone signals a prior release with an unknown trace.
    // Block new controls too until Finance can account for that trace.
    for (const key of keys) {
      const delivery = /^delivery-([0-9]{9})-(?:clock|pickup|reply)\.json$/.exec(key);
      if (delivery && !byControl.has(delivery[1]!)) throw Error('VERIFY_PUBLICATION');
    }
  }

  async readDeliveryRecord(key: string): Promise<Buffer | null> {
    if (!/^(?:trace-[a-f0-9]{64}|delivery-[0-9]{9}-(?:clock|pickup|reply))\.json$/.test(key))
      throw Error('INVALID_DELIVERY_KEY');
    try {
      return await this.readFile(await this.path('archive', key));
    } catch (error) {
      if (isCode(error, 'ENOENT')) return null;
      throw Error('VERIFY_DELIVERY');
    }
  }

  async verifyApproval(control: string, proof: Uint8Array) {
    if (!/^[0-9]{9}$/.test(control)) throw Error('VERIFY_PUBLICATION');
    const path = await this.path('archive', 'approval-' + control + '.json');
    const existing = await this.readFile(path).catch(() => null);
    if (!existing?.equals(proof)) throw Error('VERIFY_PUBLICATION');
  }

  // The exclusive link winner alone can publish. Losing workers must verify
  // the existing outbound bytes, even after a worker restart or file removal.
  async claimPublication(key: string, evidence: Uint8Array): Promise<boolean> {
    let acquired = false;
    await this.store('archive', key, evidence, () => { acquired = true; });
    return acquired;
  }

  private async store(area: Area, key: string, input: Uint8Array, created?: () => void): Promise<StoredObject> {
    // Snapshot before the first await so a caller cannot mutate in-flight bytes.
    const bytes = Buffer.from(input);
    let temporary: string | undefined;
    try {
      const target = await this.path(area, key);
      if (area === 'inbound') {
        try {
          const existing = await this.readFile(target);
          if (!existing.equals(bytes)) throw new Error('OBJECT_CONTENT_CONFLICT');
          return { key, sha256: hash(existing), size: existing.length };
        } catch (error) {
          if (!isCode(error, 'ENOENT')) throw error;
        }
      }
      const stage = `pending-${randomUUID()}.tmp`;
      temporary = area === 'inbound' ? join(this.root, stage) : await this.path(area, stage);
      const file = await open(temporary, 'wx', 0o600);
      try { await file.writeFile(bytes); await file.sync(); }
      finally { await file.close(); }
      try { await link(temporary, target); created?.(); }
      catch (error) { if (!isCode(error, 'EEXIST')) throw error; }
      // The same key/content is a retry; different content is never overwritten.
      const stored = await this.readFile(target);
      if (!stored.equals(bytes)) throw new Error('OBJECT_CONTENT_CONFLICT');
      return { key, sha256: hash(stored), size: stored.byteLength };
    } catch (error) {
      if (error instanceof Error && error.message === 'OBJECT_CONTENT_CONFLICT') throw error;
      throw new Error('LOCAL_WRITE_FAILED');
    } finally {
      if (temporary) await unlink(temporary).catch(() => undefined);
    }
  }
}
