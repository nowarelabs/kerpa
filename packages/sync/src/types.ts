import type { Result } from "@kerpa/backend";

export type OutboxOp = "insert" | "update" | "delete";

export interface SyncEvent {
  id: string;
  scope: string;
  seq: number;
  entityType: string;
  entityId: string;
  op: OutboxOp;
  payload: unknown;
  createdAt: number;
}

export interface SyncPage {
  scope: string;
  peer: string;
  fromSeq: number;
  lastSeq: number;
  events: SyncEvent[];
  hasMore: boolean;
  readAt: number;
}

export interface SyncCursor {
  scope: string;
  peer: string;
  lastSeq: number;
  lastError: string | null;
  updatedAt: number;
}

export interface SyncStatus {
  scope: string;
  peer: string;
  lastSeq: number;
  headSeq: number;
  backlog: number;
  lastError: string | null;
  updatedAt: number | null;
}

export interface SyncBacklogEntry {
  scope: string;
  peer: string;
  backlog: number;
  lastError: string | null;
}

export interface ArchiveRecord {
  id: string;
  objectKey: string;
  etag: string;
  sizeBytes: number;
  archivedAt: number;
}

export interface ArchiveSink {
  put(key: string, body: string): Promise<{ etag: string; size: number }>;
}

export interface SyncTransport {
  send(page: {
    scope: string;
    peer: string;
    events: SyncEvent[];
  }): Promise<Result<{ ackedSeq: number }>>;
}

export interface OutboxStore {
  readPage(scope: string, peer: string, limit: number): Promise<Result<SyncPage>>;
  ack(scope: string, peer: string, lastSeq: number): Promise<Result<SyncCursor>>;
  fail(scope: string, peer: string, error: string): Promise<Result<SyncCursor>>;
  status(scope: string, peer: string): Promise<Result<SyncStatus>>;
  backlog(): Promise<Result<SyncBacklogEntry[]>>;
  listToArchive(limit: number): Promise<Result<SyncEvent[]>>;
  markArchived(event: SyncEvent, record: ArchiveRecord): Promise<Result<boolean>>;
  listToPrune(cutoff: number, limit: number): Promise<Result<SyncEvent[]>>;
  pruneEvent(id: string, cutoff: number): Promise<Result<boolean>>;
}
