import { randomUUID } from 'crypto';
import { config } from './config';

interface OAuthTokenResponse {
  access_token: string;
  token_type: string;
  expires_in?: number | string;
  scope?: string;
}

interface CachedToken {
  accessToken: string;
  expiresAt: number;
}

const ENVIRONMENT_MAP: Record<string, { oauthServer: string; apiServer: string }> = {
  sandbox: {
    oauthServer: 'https://api-test.shell.com',
    apiServer: 'https://api-test.shell.com/test'
  },
  production: {
    oauthServer: 'https://api.shell.com',
    apiServer: 'https://api.shell.com'
  }
};

const CLOCK_SKEW_SECONDS = 30;

export class ShellApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly providerBody: unknown
  ) {
    super(message);
    this.name = 'ShellApiError';
  }
}

export class ShellAuthError extends Error {
  constructor(message: string, public readonly statusCode: number) {
    super(message);
    this.name = 'ShellAuthError';
  }
}

class ShellClient {
  private cachedToken: CachedToken | null = null;
  private inFlightTokenFetch: Promise<string> | null = null;

  private get servers() {
    const env = ENVIRONMENT_MAP[config.shell.env] ?? ENVIRONMENT_MAP.sandbox;
    return env;
  }

  private async fetchToken(): Promise<string> {
    const basicAuth = Buffer.from(`${config.shell.clientId}:${config.shell.clientSecret}`).toString(
      'base64'
    );

    const body = new URLSearchParams();
    body.set('grant_type', 'client_credentials');

    let response: Response;
    try {
      response = await fetch(`${this.servers.oauthServer}/v2/oauth/token`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: body.toString()
      });
    } catch (err) {
      throw new ShellAuthError(
        `Unable to reach Shell OAuth server: ${(err as Error).message}`,
        0
      );
    }

    if (!response.ok) {
      let details = '';
      try {
        details = await response.text();
      } catch {
        // ignore
      }
      throw new ShellAuthError(
        `Shell OAuth token request failed with status ${response.status}: ${details}`,
        response.status
      );
    }

    const json = (await response.json()) as OAuthTokenResponse;
    if (!json.access_token) {
      throw new ShellAuthError('Shell OAuth response did not include an access_token', response.status);
    }

    const expiresIn = Number(json.expires_in ?? 300);
    this.cachedToken = {
      accessToken: json.access_token,
      expiresAt: Date.now() + expiresIn * 1000
    };

    return this.cachedToken.accessToken;
  }

  private async getToken(): Promise<string> {
    if (this.cachedToken && this.cachedToken.expiresAt - CLOCK_SKEW_SECONDS * 1000 > Date.now()) {
      return this.cachedToken.accessToken;
    }

    if (!this.inFlightTokenFetch) {
      this.inFlightTokenFetch = this.fetchToken().finally(() => {
        this.inFlightTokenFetch = null;
      });
    }

    return this.inFlightTokenFetch;
  }

  async post<TResponse>(path: string, body: unknown): Promise<TResponse> {
    const token = await this.getToken();
    const requestId = randomUUID();

    let response: Response;
    try {
      response = await fetch(`${this.servers.apiServer}${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          RequestId: requestId
        },
        body: JSON.stringify(body)
      });
    } catch (err) {
      throw new ShellApiError(
        `Unable to reach Shell API: ${(err as Error).message}`,
        0,
        null
      );
    }

    const text = await response.text();
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = text;
      }
    }

    if (!response.ok) {
      throw new ShellApiError(
        `Shell API call to ${path} failed with status ${response.status}`,
        response.status,
        json
      );
    }

    return json as TResponse;
  }
}

export const shellClient = new ShellClient();
