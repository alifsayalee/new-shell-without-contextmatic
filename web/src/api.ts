export interface CardStatus {
  maskedPan: string | null;
  status: string;
  statusId: number;
  pending: boolean;
  temporaryBlockAllowed: boolean;
  unblockAllowed: boolean;
}

export interface LogEntry {
  timestamp: number;
  action: 'block' | 'unblock';
  reason?: string;
  result: 'success' | 'failure';
  message: string;
}

export interface StatusResponse {
  card: CardStatus;
  log: LogEntry[];
}

export class ApiError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'ApiError';
  }
}

async function handle(res: Response): Promise<StatusResponse> {
  const json = await res.json();
  if (!res.ok) {
    throw new ApiError(json.error ?? 'Something went wrong.', json.code ?? 'UNKNOWN');
  }
  return json as StatusResponse;
}

export async function fetchStatus(): Promise<StatusResponse> {
  const res = await fetch('/api/card/status', { credentials: 'include' });
  return handle(res);
}

export async function blockCard(reason: 'Lost' | 'Stolen'): Promise<StatusResponse> {
  const res = await fetch('/api/card/block', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason })
  });
  return handle(res);
}

export async function unblockCard(reason?: 'Found'): Promise<StatusResponse> {
  const res = await fetch('/api/card/unblock', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(reason ? { reason } : {})
  });
  return handle(res);
}
