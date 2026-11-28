import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';

type MockResponseSpec = {
  statusCode: number;
  headers?: Record<string, string>;
  chunks?: string[];
};

const queuedResponses: MockResponseSpec[] = [];
const httpsRequestMock = vi.fn(
  (_url: URL, _options: unknown, callback: (response: IncomingMessage) => void) => {
    const spec = queuedResponses.shift();
    if (spec === undefined) {
      throw new Error('Unexpected https.request call with no mocked response queued.');
    }
    const request = new EventEmitter() as EventEmitter & { end: () => void };
    request.end = () => {
      const response = new PassThrough() as unknown as IncomingMessage & PassThrough;
      response.statusCode = spec.statusCode;
      response.headers = spec.headers ?? {};
      queueMicrotask(() => {
        callback(response);
        for (const chunk of spec.chunks ?? []) response.write(chunk);
        response.end();
      });
    };
    return request;
  },
);

vi.mock('node:https', () => ({
  request: httpsRequestMock,
}));

const { downloadToFile, isDisallowedAddress } = await import('../src/warehouse/download.js');

const temporaryDirectories: string[] = [];

afterEach(() => {
  queuedResponses.length = 0;
  httpsRequestMock.mockClear();
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function tempDestination(name = 'download.csv'): string {
  const directory = mkdtempSync(join(tmpdir(), 'binance-mcp-download-'));
  temporaryDirectories.push(directory);
  return join(directory, name);
}

describe('warehouse download address policy', () => {
  it.each([
    '0.0.0.0',
    '10.0.0.1',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.1.1',
    '172.16.0.1',
    '192.168.0.1',
    '192.0.2.10',
    '198.18.0.1',
    '198.51.100.10',
    '203.0.113.10',
    '224.0.0.1',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:c0a8:101',
    'fc00::1',
    'fe80::1',
    'ff02::1',
    '2001:db8::1',
  ])('rejects non-public address %s', (address) => {
    expect(isDisallowedAddress(address)).toBe(true);
  });

  it.each(['1.1.1.1', '8.8.8.8', '198.51.99.10', '203.0.112.10', '2606:4700:4700::1111'])(
    'allows public address %s',
    (address) => {
      expect(isDisallowedAddress(address)).toBe(false);
    },
  );
});

describe('downloadToFile security and byte limits', () => {
  it('rejects non-HTTPS, credential-bearing, localhost, and private-IP URLs before connecting', async () => {
    await expect(
      downloadToFile('http://1.1.1.1/a.csv', tempDestination(), 1024, 5_000),
    ).rejects.toThrow('Only HTTPS');
    await expect(
      downloadToFile('https://user:pass@1.1.1.1/a.csv', tempDestination(), 1024, 5_000),
    ).rejects.toThrow('must not contain credentials');
    await expect(
      downloadToFile('https://localhost/a.csv', tempDestination(), 1024, 5_000),
    ).rejects.toThrow('Localhost');
    await expect(
      downloadToFile('https://sub.localhost/a.csv', tempDestination(), 1024, 5_000),
    ).rejects.toThrow('Localhost');
    await expect(
      downloadToFile('https://127.0.0.1/a.csv', tempDestination(), 1024, 5_000),
    ).rejects.toThrow('Non-public, private and loopback IP');
    expect(httpsRequestMock).not.toHaveBeenCalled();
  });

  it('streams a valid response to disk and follows validated HTTPS redirects', async () => {
    queuedResponses.push(
      { statusCode: 302, headers: { location: 'https://1.0.0.1/final.csv' } },
      { statusCode: 200, chunks: ['a,b\n', '1,2\n'] },
    );
    const destination = tempDestination();

    await downloadToFile('https://1.1.1.1/start.csv', destination, 1024, 5_000);

    expect(readFileSync(destination, 'utf8')).toBe('a,b\n1,2\n');
    expect(httpsRequestMock).toHaveBeenCalledTimes(2);
  });

  it('revalidates redirects and enforces the five-redirect cap', async () => {
    queuedResponses.push({
      statusCode: 302,
      headers: { location: 'https://127.0.0.1/secret.csv' },
    });
    await expect(
      downloadToFile('https://1.1.1.1/start.csv', tempDestination(), 1024, 5_000),
    ).rejects.toThrow('Non-public, private and loopback IP');

    for (let index = 0; index < 6; index += 1) {
      queuedResponses.push({
        statusCode: 302,
        headers: { location: `https://1.1.1.1/hop-${index + 1}.csv` },
      });
    }
    await expect(
      downloadToFile('https://1.1.1.1/hop-0.csv', tempDestination(), 1024, 5_000),
    ).rejects.toThrow('exceeded five HTTPS redirects');
  });

  it('rejects non-2xx responses and enforces both declared and streamed byte caps', async () => {
    queuedResponses.push({ statusCode: 404 });
    await expect(
      downloadToFile('https://1.1.1.1/missing.csv', tempDestination(), 1024, 5_000),
    ).rejects.toThrow('Download failed with HTTP 404.');

    queuedResponses.push({ statusCode: 200, headers: { 'content-length': '2048' }, chunks: ['x'] });
    await expect(
      downloadToFile('https://1.1.1.1/declared.csv', tempDestination(), 1024, 5_000),
    ).rejects.toThrow('larger than WAREHOUSE_MAX_IMPORT_BYTES');

    queuedResponses.push({ statusCode: 200, chunks: ['a'.repeat(600), 'b'.repeat(600)] });
    await expect(
      downloadToFile('https://1.1.1.1/streamed.csv', tempDestination(), 1024, 5_000),
    ).rejects.toThrow('exceeded WAREHOUSE_MAX_IMPORT_BYTES');
  });
});
