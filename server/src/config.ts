import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export interface DemoCardRef {
  payerNumber: string;
  colCoCode: number;
  cardId: number;
  pan: string;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function parseDemoCardRef(raw: string): DemoCardRef {
  const parts = raw.split(';').reduce<Record<string, string>>((acc, part) => {
    const [key, value] = part.split('=');
    if (key && value !== undefined) {
      acc[key.trim()] = value.trim();
    }
    return acc;
  }, {});

  const payerNumber = parts.PayerNumber;
  const colCoCode = parts.ColCoCode;
  const cardId = parts.CardId;
  const pan = parts.PAN;

  if (!payerNumber || !colCoCode || !cardId || !pan) {
    throw new Error(
      'SHELL_DEMO_CARD_REF must contain PayerNumber, ColCoCode, CardId and PAN (e.g. "PayerNumber=CZ00000927;ColCoCode=32;CardId=491607;PAN=7077327290223444468")'
    );
  }

  return {
    payerNumber,
    colCoCode: Number(colCoCode),
    cardId: Number(cardId),
    pan
  };
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  sessionTtlMinutes: Number(process.env.SESSION_TTL_MINUTES ?? 30),
  shell: {
    clientId: requireEnv('SHELL_CLIENT_ID'),
    clientSecret: requireEnv('SHELL_CLIENT_SECRET'),
    env: process.env.SHELL_API_ENV ?? 'sandbox',
    demoCardRef: parseDemoCardRef(requireEnv('SHELL_DEMO_CARD_REF'))
  }
};
