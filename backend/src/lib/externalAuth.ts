import { env } from '../config/env';

export type ExternalAuthResult =
  | {
      status: 'SUCCESS';
      username: string;
      fullName: string;
      email: string | null;
    }
  | { status: 'INVALID' }
  | { status: 'UNAVAILABLE'; reason: string };

interface ExternalLoginResponse {
  status?: number;
  message?: string;
  datas?: {
    username?: string;
    fullname?: string;
    email?: string;
    status?: number;
  };
}

/**
 * Authenticates a user against an external login API (e.g. AMW Data Center).
 * Expects POST JSON `{ Username, Password, RememberMe }` and `{ status: 1, datas: { ... } }` on success.
 */
export async function authenticateWithExternalApi(
  username: string,
  password: string,
): Promise<ExternalAuthResult> {
  if (!env.externalAuthUrl) {
    return { status: 'UNAVAILABLE', reason: 'EXTERNAL_AUTH_URL not configured' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.externalAuthTimeoutMs);

  try {
    const res = await fetch(env.externalAuthUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        Username: username,
        Password: password,
        RememberMe: false,
      }),
      signal: controller.signal,
    });

    if (res.status >= 500) {
      return { status: 'UNAVAILABLE', reason: `HTTP ${res.status}` };
    }

    let data: ExternalLoginResponse | null = null;
    try {
      data = (await res.json()) as ExternalLoginResponse;
    } catch {
      return res.ok
        ? { status: 'UNAVAILABLE', reason: 'Invalid JSON from external auth API' }
        : { status: 'INVALID' };
    }

    if (res.ok && data?.status === 1 && data.datas) {
      const extUsername = String(data.datas.username || username).trim();
      const extFullName = String(data.datas.fullname || extUsername).trim();
      const rawEmail = data.datas.email ? String(data.datas.email).trim().toLowerCase() : '';
      return {
        status: 'SUCCESS',
        username: extUsername,
        fullName: extFullName,
        email: rawEmail || null,
      };
    }

    return { status: 'INVALID' };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Network error';
    return { status: 'UNAVAILABLE', reason };
  } finally {
    clearTimeout(timer);
  }
}
