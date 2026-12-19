export interface ArchivedReceipt {
  sourceHash: string;
  sha256: string;
  size: number;
  archiveRef: string;
}

export interface ReceiptStorePort {
  /** Replaying the same source and content must leave one receipt. */
  record(input: ArchivedReceipt): Promise<'recorded' | 'replayed'>;
}
