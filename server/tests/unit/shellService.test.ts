import { describe, expect, it, vi, beforeEach } from 'vitest';
import { shellClient } from '../../src/shellClient';
import {
  getCardDetails,
  temporaryBlockCard,
  unblockCard,
  ShellServiceError,
  isIntermediateStatus,
  CardRecord
} from '../../src/services/shellService';
import { DemoCardRef } from '../../src/config';

vi.mock('../../src/shellClient', async () => {
  const actual = await vi.importActual<typeof import('../../src/shellClient')>('../../src/shellClient');
  return {
    ...actual,
    shellClient: { post: vi.fn() }
  };
});

const ref: DemoCardRef = {
  payerNumber: 'CZ00000927',
  colCoCode: 32,
  cardId: 491607,
  pan: '7077327290223444468'
};

const activeCard: CardRecord = {
  cardId: 491607,
  pan: '7077327290223444468',
  maskedPan: '7077327******444468',
  colCoCode: 32,
  payerNumber: 'CZ00000927',
  accountId: 1227,
  accountNumber: 'CZ00000927',
  cardExpiryDate: '20260831',
  status: 'Active',
  statusId: 1,
  temporaryBlockAllowed: true,
  unblockAllowed: false,
  permanentBlockAllowed: true
};

const blockedCard: CardRecord = {
  ...activeCard,
  status: 'Temporary Block (Customer)',
  statusId: 41,
  temporaryBlockAllowed: false,
  unblockAllowed: true
};

function detailsApiResponse(card: CardRecord) {
  return {
    Data: [
      {
        AccountId: card.accountId,
        AccountNumber: card.accountNumber,
        PayerId: 1227,
        PayerNumber: card.payerNumber,
        CardId: card.cardId,
        PAN: card.pan,
        MaskedPAN: card.maskedPan,
        ExpiryDate: card.cardExpiryDate,
        Status: card.status,
        StatusId: card.statusId,
        TemporaryBlockAllowed: card.temporaryBlockAllowed,
        UnblockAllowed: card.unblockAllowed,
        PermanentBlockAllowed: card.permanentBlockAllowed
      }
    ],
    Status: 'SUCCESS'
  };
}

describe('isIntermediateStatus', () => {
  it('recognizes Shell intermediate status ids', () => {
    expect(isIntermediateStatus(101)).toBe(true);
    expect(isIntermediateStatus(107)).toBe(true);
    expect(isIntermediateStatus(1)).toBe(false);
    expect(isIntermediateStatus(41)).toBe(false);
  });
});

describe('getCardDetails', () => {
  beforeEach(() => vi.resetAllMocks());

  it('maps a successful Shell response to a CardRecord', async () => {
    vi.mocked(shellClient.post).mockResolvedValueOnce(detailsApiResponse(activeCard));

    const card = await getCardDetails(ref);

    expect(shellClient.post).toHaveBeenCalledWith(
      '/card-management/v1/details',
      expect.objectContaining({
        Filters: expect.objectContaining({
          ColCoCode: 32,
          PayerNumber: 'CZ00000927',
          CardId: 491607,
          PAN: ref.pan
        })
      })
    );
    expect(card.status).toBe('Active');
    expect(card.statusId).toBe(1);
    expect(card.accountId).toBe(1227);
  });

  it('throws ShellServiceError when Shell returns no card data', async () => {
    vi.mocked(shellClient.post).mockResolvedValueOnce({ Data: [], Status: 'SUCCESS' });

    await expect(getCardDetails(ref)).rejects.toBeInstanceOf(ShellServiceError);
  });
});

describe('temporaryBlockCard', () => {
  beforeEach(() => vi.resetAllMocks());

  it('submits a TemporaryBlock request and reads back the resulting status', async () => {
    vi.mocked(shellClient.post)
      .mockResolvedValueOnce({ Status: 'SUCCESS', Data: [{ UpdateCardReference: 1 }] })
      .mockResolvedValueOnce(detailsApiResponse({ ...blockedCard, status: 'Active (Block in progress)', statusId: 101 }));

    const result = await temporaryBlockCard(ref, activeCard, 'Lost');

    expect(shellClient.post).toHaveBeenNthCalledWith(
      1,
      '/card-management/v1/updatestatus',
      expect.objectContaining({
        TargetStatus: 'TemporaryBlock',
        ReasonText: 'Lost',
        Cards: [
          expect.objectContaining({
            CardId: activeCard.cardId,
            AccountId: activeCard.accountId,
            AccountNumber: activeCard.accountNumber,
            CardExpiryDate: activeCard.cardExpiryDate
          })
        ]
      })
    );
    expect(result.pending).toBe(true);
    expect(result.card.statusId).toBe(101);
  });

  it('refuses to block when Shell says TemporaryBlockAllowed is false', async () => {
    await expect(temporaryBlockCard(ref, blockedCard, 'Lost')).rejects.toMatchObject({
      code: 'ACTION_NOT_ALLOWED'
    });
    expect(shellClient.post).not.toHaveBeenCalled();
  });

  it('translates a provider rejection into a ShellServiceError without changing card state', async () => {
    vi.mocked(shellClient.post).mockResolvedValueOnce({
      Status: 'FAILED',
      Errors: [{ Code: 'E0001', Title: 'Validation Error', Detail: 'CardExpiryDate required' }]
    });

    await expect(temporaryBlockCard(ref, activeCard, 'Stolen')).rejects.toThrow(/CardExpiryDate/);
  });
});

describe('unblockCard', () => {
  beforeEach(() => vi.resetAllMocks());

  it('submits an Unblock request and reads back the resulting status', async () => {
    vi.mocked(shellClient.post)
      .mockResolvedValueOnce({ Status: 'SUCCESS', Data: [{ UpdateCardReference: 2 }] })
      .mockResolvedValueOnce(detailsApiResponse(activeCard));

    const result = await unblockCard(ref, blockedCard);

    expect(shellClient.post).toHaveBeenNthCalledWith(
      1,
      '/card-management/v1/updatestatus',
      expect.objectContaining({ TargetStatus: 'Unblock' })
    );
    expect(result.card.status).toBe('Active');
    expect(result.pending).toBe(false);
  });

  it('refuses to unblock when Shell says UnblockAllowed is false', async () => {
    await expect(unblockCard(ref, activeCard)).rejects.toMatchObject({
      code: 'ACTION_NOT_ALLOWED'
    });
    expect(shellClient.post).not.toHaveBeenCalled();
  });
});
