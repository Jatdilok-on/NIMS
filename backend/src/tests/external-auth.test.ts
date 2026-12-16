import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from '../config/env';
import { authenticateWithExternalApi } from '../lib/externalAuth';

describe('External Data Center Auth Helper', () => {
  const originalUrl = env.externalAuthUrl;
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    env.externalAuthUrl = originalUrl;
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('returns UNAVAILABLE when EXTERNAL_AUTH_URL is not configured', async () => {
    env.externalAuthUrl = '';
    const res = await authenticateWithExternalApi('6900156', 'secret');
    expect(res.status).toBe('UNAVAILABLE');
  });

  it('returns SUCCESS with parsed user profile when API responds status=1', async () => {
    env.externalAuthUrl = 'https://datacenter.example.com:889/Account/Login';
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        status: 1,
        message: 'Success',
        datas: {
          username: '6900156',
          fullname: 'Test Engineer',
          email: '6900156@gmail.com',
        },
      }),
    } as unknown as Response);

    const res = await authenticateWithExternalApi('6900156', 'pass123');
    expect(res).toEqual({
      status: 'SUCCESS',
      username: '6900156',
      fullName: 'Test Engineer',
      email: '6900156@gmail.com',
    });
  });

  it('returns INVALID when API rejects credentials (status != 1)', async () => {
    env.externalAuthUrl = 'https://datacenter.example.com:889/Account/Login';
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: 0, message: 'Invalid username or password' }),
    } as unknown as Response);

    const res = await authenticateWithExternalApi('6900156', 'wrong');
    expect(res).toEqual({ status: 'INVALID' });
  });

  it('returns UNAVAILABLE on network error so local fallback can proceed', async () => {
    env.externalAuthUrl = 'https://datacenter.example.com:889/Account/Login';
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));

    const res = await authenticateWithExternalApi('admin', 'localpass');
    expect(res.status).toBe('UNAVAILABLE');
  });
});
