import { randomUUID } from 'crypto';
import { config } from '../config';
import { CardRecord } from '../services/shellService';

export interface PendingAction {
  type: 'block' | 'unblock';
  submittedAt: number;
}

export interface LogEntry {
  timestamp: number;
  action: 'block' | 'unblock';
  reason?: string;
  result: 'success' | 'failure';
  message: string;
}

export interface DriverSession {
  id: string;
  createdAt: number;
  lastAccessedAt: number;
  card: CardRecord | null;
  pendingAction: PendingAction | null;
  log: LogEntry[];
}

const sessions = new Map<string, DriverSession>();

function ttlMs(): number {
  return config.sessionTtlMinutes * 60 * 1000;
}

function isExpired(session: DriverSession): boolean {
  return Date.now() - session.lastAccessedAt > ttlMs();
}

export function createSession(): DriverSession {
  const session: DriverSession = {
    id: randomUUID(),
    createdAt: Date.now(),
    lastAccessedAt: Date.now(),
    card: null,
    pendingAction: null,
    log: []
  };
  sessions.set(session.id, session);
  return session;
}

export function getSession(id: string | undefined): DriverSession | null {
  if (!id) return null;
  const session = sessions.get(id);
  if (!session) return null;
  if (isExpired(session)) {
    sessions.delete(id);
    return null;
  }
  session.lastAccessedAt = Date.now();
  return session;
}

export function touchSession(session: DriverSession): void {
  session.lastAccessedAt = Date.now();
}

export function appendLog(session: DriverSession, entry: Omit<LogEntry, 'timestamp'>): void {
  session.log.push({ ...entry, timestamp: Date.now() });
  if (session.log.length > 20) {
    session.log.shift();
  }
}

export function sweepExpiredSessions(): number {
  let removed = 0;
  for (const [id, session] of sessions) {
    if (isExpired(session)) {
      sessions.delete(id);
      removed += 1;
    }
  }
  return removed;
}

export function sessionCount(): number {
  return sessions.size;
}

let sweepInterval: NodeJS.Timeout | null = null;

export function startSweeper(intervalMs = 60_000): void {
  if (sweepInterval) return;
  sweepInterval = setInterval(() => sweepExpiredSessions(), intervalMs);
  sweepInterval.unref();
}

export function stopSweeper(): void {
  if (sweepInterval) {
    clearInterval(sweepInterval);
    sweepInterval = null;
  }
}

/** Test-only: clears all sessions and stops the sweeper. */
export function resetStoreForTests(): void {
  sessions.clear();
  stopSweeper();
}
