import { createHash } from 'node:crypto';
import {
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import type { ClaimFileExchangePort, InboundObject, StoredObject } from '@rez-claims/domain';

type Layout = {
  exchangeBucket: string;
  archiveBucket: string;
  inboundPrefix: string;
  outboundPrefix: string;
  archivePrefix: string;
  maxBytes: number;
};
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest();
const safePath = (key: string) =>
  key.split('/').every((s) => s !== '' && s !== '.' && s !== '..' && !/[\\\x00-\x1f]/.test(s));

// No ambient client, bucket discovery or credentials. Composition remains local-only.
export class S3ExchangeAdapter implements ClaimFileExchangePort {
  private readonly layout: Readonly<Layout>;
  private listed = new Map<string, { etag: string; size: number }>();
  constructor(
    private readonly client: Pick<S3Client, 'send'>,
    layout: Layout,
  ) {
    const {
      exchangeBucket,
      archiveBucket,
      inboundPrefix,
      outboundPrefix,
      archivePrefix,
      maxBytes,
    } = layout;
    if (
      ![exchangeBucket, archiveBucket].every((v) => /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(v)) ||
      exchangeBucket === archiveBucket ||
      ![inboundPrefix, outboundPrefix, archivePrefix].every(
        (p) => p.endsWith('/') && safePath(p.slice(0, -1)),
      ) ||
      inboundPrefix.startsWith(outboundPrefix) ||
      outboundPrefix.startsWith(inboundPrefix) ||
      !Number.isSafeInteger(maxBytes) ||
      maxBytes <= 0
    )
      throw new Error('INVALID_EXCHANGE_LAYOUT');
    this.layout = Object.freeze({ ...layout });
  }
  async listInbound() {
    const { exchangeBucket: Bucket, inboundPrefix: Prefix } = this.layout;
    this.listed.clear();
    const result: InboundObject[] = [];
    const listed = new Map<string, { etag: string; size: number }>();
    const tokens = new Set<string>();
    let token: string | undefined;
    try {
      for (;;) {
        const page = await this.client.send(
          new ListObjectsV2Command({ Bucket, Prefix, ContinuationToken: token }),
        );
        for (const item of page.Contents ?? []) {
          if (!item.Key?.startsWith(Prefix)) throw new Error();
          if (item.Key.endsWith('/') && item.Size === 0) continue;
          const key = item.Key.slice(Prefix.length);
          if (
            !safePath(key) ||
            listed.has(key) ||
            !item.ETag ||
            item.Size === undefined ||
            !Number.isSafeInteger(item.Size) ||
            item.Size < 0 ||
            !item.LastModified ||
            !Number.isFinite(item.LastModified.getTime())
          )
            throw new Error();
          listed.set(key, { etag: item.ETag, size: item.Size });
          result.push({ key, size: item.Size, modifiedAt: item.LastModified, revision: item.ETag });
        }
        if (!page.IsTruncated) {
          if (page.NextContinuationToken !== undefined) throw new Error();
          break;
        }
        token = page.NextContinuationToken;
        if (!token || tokens.has(token)) throw new Error();
        tokens.add(token);
      }
      this.listed = listed;
      return result;
    } catch {
      throw new Error('EXCHANGE_LIST_FAILED');
    }
  }
  private async read(Bucket: string, Key: string, size?: number, IfMatch?: string) {
    if (size !== undefined && size > this.layout.maxBytes) throw new Error();
    const { Body, ContentLength, ETag } = await this.client.send(
      new GetObjectCommand({ Bucket, Key, IfMatch }),
    );
    if (!Body) throw new Error();
    if (
      (IfMatch !== undefined && ETag !== IfMatch) ||
      ContentLength === undefined ||
      !Number.isSafeInteger(ContentLength) ||
      ContentLength < 0 ||
      ContentLength > this.layout.maxBytes ||
      (size !== undefined && ContentLength !== size)
    ) {
      if ('destroy' in Body) Body.destroy();
      throw new Error();
    }
    const bytes = await Body.transformToByteArray();
    if (bytes.length !== ContentLength) throw new Error();
    return bytes;
  }
  async readInbound(key: string, revision?: string) {
    try {
      const listed = this.listed.get(key);
      if (!listed || (revision !== undefined && listed.etag !== revision)) throw new Error();
      return await this.read(
        this.layout.exchangeBucket,
        this.layout.inboundPrefix + key,
        listed.size,
        listed.etag,
      );
    } catch {
      throw new Error('EXCHANGE_READ_FAILED');
    }
  }
  // Recovery uses the trusted receipt digest, never a partner key or listing.
  async readVerifiedArchive(digest: string): Promise<Buffer> {
    if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('INVALID_ARCHIVE_DIGEST');
    const { archiveBucket, archivePrefix } = this.layout;
    try {
      const bytes = await this.read(archiveBucket, archivePrefix + digest + '.bin');
      if (hash(bytes).toString('hex') !== digest) throw new Error();
      return Buffer.from(bytes);
    } catch {
      throw new Error('ARCHIVE_READ_FAILED');
    }
  }
  async archive(key: string, input: Uint8Array) {
    const { archiveBucket, archivePrefix } = this.layout;
    if (key !== hash(input).toString('hex') + '.bin') throw new Error('INVALID_ARCHIVE_KEY');
    return this.store(archiveBucket, archivePrefix, key, input, true);
  }
  async publishOutbound(key: string, input: Uint8Array) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,119}(?:\.[A-Za-z0-9]{1,8})?$/.test(key))
      throw new Error('INVALID_OUTBOUND_KEY');
    return this.store(this.layout.exchangeBucket, this.layout.outboundPrefix, key, input, false);
  }
  private async store(
    Bucket: string,
    prefix: string,
    key: string,
    input: Uint8Array,
    archive: boolean,
  ): Promise<StoredObject> {
    if (input.length > this.layout.maxBytes) throw new Error('OBJECT_TOO_LARGE');
    const Body = Buffer.from(input);
    const Key = prefix + key;
    const digest = hash(Body);
    const ChecksumSHA256 = digest.toString('base64');
    try {
      let verified = false;
      try {
        const put = await this.client.send(
          new PutObjectCommand({ Bucket, Key, Body, IfNoneMatch: '*', ChecksumSHA256 }),
        );
        verified = put.ChecksumSHA256 === ChecksumSHA256;
      } catch (error) {
        if (
          (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode !== 412
        )
          throw error;
      }
      if (archive) {
        const copy = await this.read(Bucket, Key, Body.length);
        if (!hash(copy).equals(digest)) throw new Error();
      } else if (!verified) {
        // Outbound is write-only. A collision cannot establish delivery.
        throw new Error();
      }
      return { key, sha256: digest.toString('hex'), size: Body.length };
    } catch {
      throw new Error(archive ? 'ARCHIVE_VERIFICATION_FAILED' : 'OUTBOUND_UNCONFIRMED');
    }
  }
}
