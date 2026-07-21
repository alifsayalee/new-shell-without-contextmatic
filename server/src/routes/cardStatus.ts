import { Router, Request, Response, NextFunction } from 'express';
import { config } from '../config';
import {
  createSession,
  getSession,
  appendLog,
  DriverSession
} from '../stores/sessionStore';
import {
  getCardDetails,
  temporaryBlockCard,
  unblockCard,
  ShellServiceError,
  CardRecord,
  isIntermediateStatus
} from '../services/shellService';
import { blockRequestSchema, unblockRequestSchema } from '../schemas/cardStatus';

const SESSION_COOKIE = 'sid';

declare module 'express-serve-static-core' {
  interface Request {
    driverSession?: DriverSession;
  }
}

export const cardStatusRouter = Router();

cardStatusRouter.use((req: Request, res: Response, next: NextFunction) => {
  const existing = getSession(req.cookies?.[SESSION_COOKIE]);
  const session = existing ?? createSession();

  if (!existing) {
    res.cookie(SESSION_COOKIE, session.id, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: config.sessionTtlMinutes * 60 * 1000
    });
  }

  req.driverSession = session;
  next();
});

function serializeCard(card: CardRecord, pending: boolean) {
  return {
    maskedPan: card.maskedPan ?? null,
    status: card.status,
    statusId: card.statusId,
    pending,
    temporaryBlockAllowed: card.temporaryBlockAllowed,
    unblockAllowed: card.unblockAllowed
  };
}

function handleShellError(res: Response, err: unknown): void {
  if (err instanceof ShellServiceError) {
    const statusCode = err.code === 'ACTION_NOT_ALLOWED' ? 409 : 502;
    res.status(statusCode).json({ error: err.message, code: err.code ?? 'SHELL_ERROR' });
    return;
  }
  res.status(500).json({ error: 'An unexpected error occurred.', code: 'INTERNAL_ERROR' });
}

cardStatusRouter.get('/status', async (req: Request, res: Response) => {
  const session = req.driverSession!;
  try {
    const card = await getCardDetails(config.shell.demoCardRef);
    session.card = card;
    const pending = isIntermediateStatus(card.statusId);
    if (!pending) {
      session.pendingAction = null;
    }
    res.json({ card: serializeCard(card, pending), log: session.log });
  } catch (err) {
    handleShellError(res, err);
  }
});

cardStatusRouter.post('/block', async (req: Request, res: Response) => {
  const session = req.driverSession!;
  const parsed = blockRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'A valid reason (Lost or Stolen) is required.', code: 'VALIDATION_ERROR' });
    return;
  }

  if (session.pendingAction) {
    res.status(409).json({
      error: `A ${session.pendingAction.type} request is already being processed by Shell for this card.`,
      code: 'ACTION_IN_PROGRESS'
    });
    return;
  }

  try {
    const current = session.card ?? (await getCardDetails(config.shell.demoCardRef));
    const { card, pending } = await temporaryBlockCard(config.shell.demoCardRef, current, parsed.data.reason);

    session.card = card;
    session.pendingAction = pending ? { type: 'block', submittedAt: Date.now() } : null;
    appendLog(session, {
      action: 'block',
      reason: parsed.data.reason,
      result: 'success',
      message: `Temporary block submitted (reason: ${parsed.data.reason}). Status: ${card.status}.`
    });

    res.json({ card: serializeCard(card, pending), log: session.log });
  } catch (err) {
    if (err instanceof ShellServiceError) {
      appendLog(session, {
        action: 'block',
        reason: parsed.data.reason,
        result: 'failure',
        message: err.message
      });
    }
    handleShellError(res, err);
  }
});

cardStatusRouter.post('/unblock', async (req: Request, res: Response) => {
  const session = req.driverSession!;
  const parsed = unblockRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request.', code: 'VALIDATION_ERROR' });
    return;
  }

  if (session.pendingAction) {
    res.status(409).json({
      error: `A ${session.pendingAction.type} request is already being processed by Shell for this card.`,
      code: 'ACTION_IN_PROGRESS'
    });
    return;
  }

  try {
    const current = session.card ?? (await getCardDetails(config.shell.demoCardRef));
    const { card, pending } = await unblockCard(config.shell.demoCardRef, current);

    session.card = card;
    session.pendingAction = pending ? { type: 'unblock', submittedAt: Date.now() } : null;
    appendLog(session, {
      action: 'unblock',
      reason: parsed.data.reason,
      result: 'success',
      message: `Unblock submitted. Status: ${card.status}.`
    });

    res.json({ card: serializeCard(card, pending), log: session.log });
  } catch (err) {
    if (err instanceof ShellServiceError) {
      appendLog(session, {
        action: 'unblock',
        result: 'failure',
        message: err.message
      });
    }
    handleShellError(res, err);
  }
});
