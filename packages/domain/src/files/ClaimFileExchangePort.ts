export interface InboundObject {
  key: string;
  size: number;
  modifiedAt: Date;
  revision?: string;
}
export interface StoredObject {
  key: string;
  sha256: string;
  size: number;
}
/** Transport only. Receipt, stable-file, queue and parsing policy belongs to B3/B5. */
export interface ClaimFileExchangePort {
  listInbound(): Promise<InboundObject[]>;
  /** When listed, the revision identifies the exact input observed by this poll. */
  readInbound(key: string, revision?: string): Promise<Uint8Array>;
  archive(key: string, bytes: Uint8Array): Promise<StoredObject>;
  publishOutbound(key: string, bytes: Uint8Array): Promise<StoredObject>;
}
