import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('../../src/shellClient', async () => {
  const actual = await vi.importActual<typeof import('../../src/shellClient')>('../../src/shellClient');
  return {
    ...actual,
    shellClient: { post: vi.fn() }
  };
});

import { shellClient } from '../../src/shellClient';
import { cardStatusRouter } from '../../src/routes/cardStatus';
import { resetStoreForTests } from '../../src/stores/sessionStore';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/card', cardStatusRouter);
  return app;
}

function detailsResponse(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    Data: [
      {
        AccountId: 1227,
        AccountNumber: 'CZ00000927',
        PayerId: 1227,
        PayerNumber: 'CZ00000927',
        CardId: 491607,
        PAN: '7077327290223444468',
        MaskedPAN: '7077327******444468',
        ExpiryDate: '20260831',
        Status: 'Active',
        StatusId: 1,
        TemporaryBlockAllowed: true,
        UnblockAllowed: false,
        PermanentBlockAllowed: true,
        ...overrides
      }
    ],
    Status: 'SUCCESS'
  };
}

describe('card status routes', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetStoreForTests();
  });

  it('GET /status returns the current card and sets a session cookie', async () => {
    vi.mocked(shellClient.post).mockResolvedValueOnce(detailsResponse());
    const app = buildApp();

    const res = await request(app).get('/api/card/status');

    expect(res.status).toBe(200);
    expect(res.body.card.status).toBe('Active');
    expect(res.headers['set-cookie']?.[0]).toMatch(/^sid=/);
  });

  it('POST /block rejects an invalid reason before calling Shell', async () => {
    const app = buildApp();

    const res = await request(app).post('/api/card/block').send({ reason: 'Misplaced' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(shellClient.post).not.toHaveBeenCalled();
  });

  it('POST /block succeeds and reflects the pending status from Shell', async () => {
    vi.mocked(shellClient.post)
      .mockResolvedValueOnce(detailsResponse())
      .mockResolvedValueOnce({ Status: 'SUCCESS', Data: [{ UpdateCardReference: 1 }] })
      .mockResolvedValueOnce(
        detailsResponse({
          Status: 'Active (Block in progress)',
          StatusId: 101,
          TemporaryBlockAllowed: true,
          UnblockAllowed: false
        })
      );

    const agent = request.agent(buildApp());
    await agent.get('/api/card/status');
    const res = await agent.post('/api/card/block').send({ reason: 'Lost' });

    expect(res.status).toBe(200);
    expect(res.body.card.pending).toBe(true);
    expect(res.body.log).toHaveLength(1);
    expect(res.body.log[0].action).toBe('block');
  });

  it('rejects a second action while one is already pending for the session', async () => {
    vi.mocked(shellClient.post)
      .mockResolvedValueOnce(detailsResponse())
      .mockResolvedValueOnce({ Status: 'SUCCESS', Data: [{ UpdateCardReference: 1 }] })
      .mockResolvedValueOnce(
        detailsResponse({ Status: 'Active (Block in progress)', StatusId: 101, UnblockAllowed: false })
      );

    const agent = request.agent(buildApp());
    await agent.get('/api/card/status');
    await agent.post('/api/card/block').send({ reason: 'Lost' });

    const second = await agent.post('/api/card/block').send({ reason: 'Stolen' });

    expect(second.status).toBe(409);
    expect(second.body.code).toBe('ACTION_IN_PROGRESS');
  });

  it('leaves session state unchanged and surfaces the provider error on failure (AC-03)', async () => {
    vi.mocked(shellClient.post)
      .mockResolvedValueOnce(detailsResponse())
      .mockResolvedValueOnce({
        Status: 'FAILED',
        Errors: [{ Code: 'E0001', Title: 'Validation Error', Detail: 'CardExpiryDate required' }]
      })
      .mockResolvedValueOnce(detailsResponse());

    const agent = request.agent(buildApp());
    const before = await agent.get('/api/card/status');
    const res = await agent.post('/api/card/block').send({ reason: 'Lost' });

    expect(res.status).toBe(502);
    expect(res.body.error).toMatch(/CardExpiryDate/);

    const after = await agent.get('/api/card/status');
    expect(after.body.card.status).toBe(before.body.card.status);
  });

  it('refuses to unblock an already-active card without calling the update endpoint', async () => {
    vi.mocked(shellClient.post).mockResolvedValueOnce(detailsResponse());

    const agent = request.agent(buildApp());
    await agent.get('/api/card/status');
    const res = await agent.post('/api/card/unblock').send({});

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ACTION_NOT_ALLOWED');
    expect(shellClient.post).toHaveBeenCalledTimes(1);
  });
});
