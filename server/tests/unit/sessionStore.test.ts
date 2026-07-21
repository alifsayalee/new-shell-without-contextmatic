import { describe, expect, it, beforeEach, vi, afterEach } from 'vitest';

describe('sessionStore', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates a fresh session with empty state', async () => {
    const { createSession } = await import('../../src/stores/sessionStore');
    const session = createSession();

    expect(session.card).toBeNull();
    expect(session.pendingAction).toBeNull();
    expect(session.log).toEqual([]);
    expect(session.id).toBeTruthy();
  });

  it('retrieves an existing session by id and slides its TTL', async () => {
    const { createSession, getSession } = await import('../../src/stores/sessionStore');
    const created = createSession();

    vi.advanceTimersByTime(5 * 60 * 1000);
    const retrieved = getSession(created.id);

    expect(retrieved?.id).toBe(created.id);
  });

  it('expires a session after the TTL window elapses with no access', async () => {
    const { createSession, getSession } = await import('../../src/stores/sessionStore');
    const created = createSession();

    vi.advanceTimersByTime(31 * 60 * 1000);
    const retrieved = getSession(created.id);

    expect(retrieved).toBeNull();
  });

  it('returns null for an unknown session id', async () => {
    const { getSession } = await import('../../src/stores/sessionStore');
    expect(getSession('does-not-exist')).toBeNull();
  });

  it('appendLog records entries and caps history at 20', async () => {
    const { createSession, appendLog } = await import('../../src/stores/sessionStore');
    const session = createSession();

    for (let i = 0; i < 25; i++) {
      appendLog(session, { action: 'block', result: 'success', message: `entry ${i}` });
    }

    expect(session.log).toHaveLength(20);
    expect(session.log[session.log.length - 1].message).toBe('entry 24');
  });

  it('sweepExpiredSessions removes only expired sessions', async () => {
    const { createSession, sweepExpiredSessions, getSession } = await import(
      '../../src/stores/sessionStore'
    );
    const stale = createSession();
    vi.advanceTimersByTime(31 * 60 * 1000);
    const fresh = createSession();

    const removed = sweepExpiredSessions();

    expect(removed).toBe(1);
    expect(getSession(stale.id)).toBeNull();
    expect(getSession(fresh.id)?.id).toBe(fresh.id);
  });
});
