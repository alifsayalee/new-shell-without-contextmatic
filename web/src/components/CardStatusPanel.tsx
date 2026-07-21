import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, CardStatus, LogEntry, blockCard, fetchStatus, unblockCard } from '../api';

type ConfirmMode = 'none' | 'block' | 'unblock';

function statusTone(card: CardStatus): 'active' | 'blocked' | 'pending' | 'other' {
  if (card.pending) return 'pending';
  if (card.statusId === 1) return 'active';
  if (card.statusId === 41 || card.statusId === 42) return 'blocked';
  return 'other';
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString();
}

export function CardStatusPanel() {
  const [card, setCard] = useState<CardStatus | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmMode, setConfirmMode] = useState<ConfirmMode>('none');
  const [blockReason, setBlockReason] = useState<'Lost' | 'Stolen'>('Lost');
  const [submitting, setSubmitting] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    try {
      const data = await fetchStatus();
      setCard(data.card);
      setLog(data.log);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reach the server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (card?.pending && !pollRef.current) {
      pollRef.current = setInterval(refresh, 5000);
    }
    if (!card?.pending && pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [card?.pending, refresh]);

  async function handleBlock() {
    setSubmitting(true);
    setError(null);
    try {
      const data = await blockCard(blockReason);
      setCard(data.card);
      setLog(data.log);
      setConfirmMode('none');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not submit the block request.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUnblock() {
    setSubmitting(true);
    setError(null);
    try {
      const data = await unblockCard('Found');
      setCard(data.card);
      setLog(data.log);
      setConfirmMode('none');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not submit the unblock request.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="panel">Loading your card…</div>;
  }

  if (!card) {
    return (
      <div className="panel">
        <p className="error-banner">{error ?? 'Your card could not be loaded.'}</p>
        <button onClick={refresh}>Retry</button>
      </div>
    );
  }

  const tone = statusTone(card);

  return (
    <div className="panel">
      <div className="card-visual">
        <div className="card-pan">{card.maskedPan ?? '•••• •••• •••• ••••'}</div>
        <div className={`status-badge status-${tone}`}>
          {card.pending && <span className="spinner" aria-hidden="true" />}
          {card.status}
        </div>
      </div>

      {error && (
        <div className="error-banner">
          {error}
          <button className="link-button" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      {card.pending && (
        <p className="hint">
          Shell is processing this request. This can take a little while — the status above
          will update automatically.
        </p>
      )}

      {confirmMode === 'none' && (
        <div className="actions">
          <button
            className="btn btn-danger"
            disabled={!card.temporaryBlockAllowed || card.pending}
            onClick={() => setConfirmMode('block')}
          >
            Block my card
          </button>
          <button
            className="btn btn-primary"
            disabled={!card.unblockAllowed || card.pending}
            onClick={() => setConfirmMode('unblock')}
          >
            Unblock my card
          </button>
        </div>
      )}

      {confirmMode === 'block' && (
        <div className="confirm-box">
          <p>Why are you blocking this card?</p>
          <label className="radio">
            <input
              type="radio"
              name="reason"
              value="Lost"
              checked={blockReason === 'Lost'}
              onChange={() => setBlockReason('Lost')}
            />
            Lost
          </label>
          <label className="radio">
            <input
              type="radio"
              name="reason"
              value="Stolen"
              checked={blockReason === 'Stolen'}
              onChange={() => setBlockReason('Stolen')}
            />
            Stolen
          </label>
          <div className="confirm-actions">
            <button className="btn btn-danger" disabled={submitting} onClick={handleBlock}>
              {submitting ? 'Blocking…' : 'Confirm block'}
            </button>
            <button className="btn btn-secondary" disabled={submitting} onClick={() => setConfirmMode('none')}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {confirmMode === 'unblock' && (
        <div className="confirm-box">
          <p>Card turned up? Confirm to restore it to active.</p>
          <div className="confirm-actions">
            <button className="btn btn-primary" disabled={submitting} onClick={handleUnblock}>
              {submitting ? 'Unblocking…' : 'Confirm unblock'}
            </button>
            <button className="btn btn-secondary" disabled={submitting} onClick={() => setConfirmMode('none')}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {log.length > 0 && (
        <div className="log">
          <h2>Recent activity</h2>
          <ul>
            {[...log].reverse().map((entry) => (
              <li key={entry.timestamp} className={`log-entry log-${entry.result}`}>
                <span className="log-time">{formatTime(entry.timestamp)}</span>
                <span>{entry.message}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
