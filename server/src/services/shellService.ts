import { shellClient, ShellApiError, ShellAuthError } from '../shellClient';
import { DemoCardRef } from '../config';

export interface CardRecord {
  cardId: number;
  pan: string;
  maskedPan?: string;
  colCoCode: number;
  colCoId?: number;
  payerNumber: string;
  payerId?: number;
  accountId: number;
  accountNumber: string;
  cardExpiryDate: string;
  status: string;
  statusId: number;
  temporaryBlockAllowed: boolean;
  unblockAllowed: boolean;
  permanentBlockAllowed: boolean;
}

export type BlockReason = 'Lost' | 'Stolen';

/**
 * Statuses 101-108 are Shell's "intermediate" markers: a status-change request
 * has been accepted and is still being processed asynchronously by the Shell
 * Card Platform (observed to take ~40s in sandbox for a TemporaryBlock).
 */
const INTERMEDIATE_STATUS_IDS = new Set([101, 102, 103, 104, 105, 106, 107, 108]);

export function isIntermediateStatus(statusId: number): boolean {
  return INTERMEDIATE_STATUS_IDS.has(statusId);
}

export class ShellServiceError extends Error {
  constructor(message: string, public readonly code?: string) {
    super(message);
    this.name = 'ShellServiceError';
  }
}

interface ShellErrorDetail {
  Code?: string;
  Title?: string;
  Detail?: string;
  AdditionalInfo?: Record<string, unknown>;
}

interface CardDetailsApiResponse {
  Data?: Array<{
    AccountId: number;
    AccountNumber: string;
    PayerId?: number;
    PayerNumber: string;
    ColCoCountryCode?: string;
    CardId: number;
    PAN: string;
    MaskedPAN?: string;
    ExpiryDate: string;
    Status: string;
    StatusId: number;
    TemporaryBlockAllowed: boolean;
    UnblockAllowed: boolean;
    PermanentBlockAllowed: boolean;
  }>;
  Status: string;
  Errors?: ShellErrorDetail[];
}

interface UpdateCardStatusApiResponse {
  RequestId?: string;
  Status: string;
  MainReference?: number | null;
  Data?: Array<{ UpdateCardReference?: number; CardId?: number }>;
  Errors?: ShellErrorDetail[];
}

function describeShellError(errors: ShellErrorDetail[] | undefined, fallback: string): string {
  if (!errors || errors.length === 0) {
    return fallback;
  }
  return errors
    .map((e) => {
      const extra = e.AdditionalInfo?.ValidationErrorDescription;
      const parts = [e.Title, e.Detail, typeof extra === 'string' ? extra : null].filter(Boolean);
      return parts.join(' - ') || fallback;
    })
    .join('; ');
}

function translateShellFailure(err: unknown): ShellServiceError {
  if (err instanceof ShellAuthError) {
    return new ShellServiceError(
      'Could not authenticate with Shell. Please try again in a moment.',
      'AUTH_FAILED'
    );
  }
  if (err instanceof ShellApiError) {
    const body = err.providerBody as { Errors?: ShellErrorDetail[] } | null;
    const message = describeShellError(
      body?.Errors,
      'Shell was unable to process this request right now.'
    );
    return new ShellServiceError(message, 'PROVIDER_ERROR');
  }
  return new ShellServiceError('An unexpected error occurred while contacting Shell.', 'UNKNOWN');
}

export async function getCardDetails(ref: DemoCardRef): Promise<CardRecord> {
  try {
    const response = await shellClient.post<CardDetailsApiResponse>(
      '/card-management/v1/details',
      {
        Filters: {
          ColCoCode: ref.colCoCode,
          PayerNumber: ref.payerNumber,
          AccountNumber: ref.payerNumber,
          CardId: ref.cardId,
          PAN: ref.pan,
          IncludeIntermediateStatus: true
        }
      }
    );

    const card = response.Data?.[0];
    if (!card) {
      throw new ShellServiceError('Shell did not return details for the linked card.', 'NOT_FOUND');
    }

    return {
      cardId: card.CardId,
      pan: card.PAN,
      maskedPan: card.MaskedPAN,
      colCoCode: ref.colCoCode,
      payerNumber: card.PayerNumber,
      payerId: card.PayerId,
      accountId: card.AccountId,
      accountNumber: card.AccountNumber,
      cardExpiryDate: card.ExpiryDate,
      status: card.Status,
      statusId: card.StatusId,
      temporaryBlockAllowed: card.TemporaryBlockAllowed,
      unblockAllowed: card.UnblockAllowed,
      permanentBlockAllowed: card.PermanentBlockAllowed
    };
  } catch (err) {
    if (err instanceof ShellServiceError) throw err;
    throw translateShellFailure(err);
  }
}

async function submitStatusChange(
  card: CardRecord,
  targetStatus: 'TemporaryBlock' | 'Unblock',
  reasonText?: string
): Promise<void> {
  const body: Record<string, unknown> = {
    Cards: [
      {
        CardId: card.cardId,
        ColCoCode: card.colCoCode,
        PayerNumber: card.payerNumber,
        AccountId: card.accountId,
        AccountNumber: card.accountNumber,
        PAN: card.pan,
        CardExpiryDate: card.cardExpiryDate,
        Caller: 'NextGenUI',
        NotifyCaller: false,
        NotifyCallerOnSync: false,
        OrderCardReplacement: false
      }
    ],
    TargetStatus: targetStatus
  };

  if (reasonText) {
    body.ReasonText = reasonText;
  }

  try {
    const response = await shellClient.post<UpdateCardStatusApiResponse>(
      '/card-management/v1/updatestatus',
      body
    );

    if (response.Status !== 'SUCCESS') {
      throw new ShellServiceError(
        describeShellError(response.Errors, `Shell rejected the ${targetStatus} request.`),
        'PROVIDER_REJECTED'
      );
    }
  } catch (err) {
    if (err instanceof ShellServiceError) throw err;
    throw translateShellFailure(err);
  }
}

export interface StatusChangeResult {
  card: CardRecord;
  /** True if Shell is still asynchronously processing the request. */
  pending: boolean;
}

export async function temporaryBlockCard(
  ref: DemoCardRef,
  current: CardRecord,
  reason: BlockReason
): Promise<StatusChangeResult> {
  if (!current.temporaryBlockAllowed) {
    throw new ShellServiceError(
      `This card cannot be temporarily blocked right now (current status: ${current.status}).`,
      'ACTION_NOT_ALLOWED'
    );
  }

  await submitStatusChange(current, 'TemporaryBlock', reason);
  const card = await getCardDetails(ref);
  return { card, pending: isIntermediateStatus(card.statusId) };
}

export async function unblockCard(
  ref: DemoCardRef,
  current: CardRecord
): Promise<StatusChangeResult> {
  if (!current.unblockAllowed) {
    throw new ShellServiceError(
      `This card cannot be unblocked right now (current status: ${current.status}).`,
      'ACTION_NOT_ALLOWED'
    );
  }

  await submitStatusChange(current, 'Unblock');
  const card = await getCardDetails(ref);
  return { card, pending: isIntermediateStatus(card.statusId) };
}
