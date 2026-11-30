import { ConfigService } from '@nestjs/config';
import { waitUntil } from '@vercel/functions';
import { RevalidationService } from './revalidation.service';

jest.mock('@vercel/functions', () => ({ waitUntil: jest.fn() }));

function service(webUrl?: string): RevalidationService {
  const values: Record<string, string | undefined> = {
    'revalidate.webUrl': webUrl,
    'revalidate.secret': 's3cret',
  };
  return new RevalidationService({
    get: (key: string) => values[key],
  } as unknown as ConfigService);
}

describe('RevalidationService', () => {
  const fetchMock = jest.fn();
  const realFetch = global.fetch;

  afterAll(() => {
    global.fetch = realFetch;
  });

  beforeEach(() => {
    jest.mocked(waitUntil).mockReset();
    fetchMock.mockReset();
    global.fetch = fetchMock;
  });

  it('mantiene viva la función hasta que el aviso termina (waitUntil)', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    service('https://front.test/api/revalidate').dispatch('origen', [
      'products',
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://front.test/api/revalidate');
    expect(JSON.parse(init.body as string)).toEqual({
      tenantSlug: 'origen',
      tags: ['products'],
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);

    expect(waitUntil).toHaveBeenCalledTimes(1);
    const waited = jest.mocked(waitUntil).mock.calls[0][0];
    await expect(waited).resolves.toBeUndefined();
  });

  it('un front caído no rompe ni rechaza la promesa esperada', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));
    service('https://front.test/api/revalidate').dispatch('origen', [
      'content',
    ]);

    const waited = jest.mocked(waitUntil).mock.calls[0][0];
    await expect(waited).resolves.toBeUndefined();
  });

  it('sin URL configurada o sin etiquetas no avisa', () => {
    service(undefined).dispatch('origen', ['products']);
    service('https://front.test/api/revalidate').dispatch('origen', []);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(waitUntil).not.toHaveBeenCalled();
  });
});
