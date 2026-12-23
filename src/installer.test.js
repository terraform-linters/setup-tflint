import fs from 'fs';
import os from 'os';
import path from 'path';

import { jest } from '@jest/globals';

jest.unstable_mockModule('@actions/core', () => ({
  info: jest.fn(),
  debug: jest.fn(),
}));

jest.unstable_mockModule('@actions/tool-cache', () => ({
  cacheDir: jest.fn(),
  downloadTool: jest.fn(),
  extractZip: jest.fn(),
  find: jest.fn(),
}));

const tc = await import('@actions/tool-cache');
const { downloadCLI, fileSHA256, installCLI, verifyChecksum } = await import('./installer.js');

describe('verifyChecksum', () => {
  it('does not throw when the checksum list is empty', () => {
    expect(() => verifyChecksum('abc123', [])).not.toThrow();
  });

  it('does not throw when the checksum matches', () => {
    expect(() => verifyChecksum('abc123', ['abc123', 'def456'])).not.toThrow();
  });

  it('throws on a mismatched checksum', () => {
    expect(() => verifyChecksum('zzz', ['abc123', 'def456'])).toThrow(
      'Mismatched checksum: expected one of abc123, def456, but got zzz',
    );
  });
});

let zipPath;

beforeEach(() => {
  jest.clearAllMocks();
  zipPath = path.join(os.tmpdir(), `installer-test-${Date.now()}.zip`);
  fs.writeFileSync(zipPath, 'tflint zip contents'); // eslint-disable-line security/detect-non-literal-fs-filename
});

afterEach(() => {
  fs.rmSync(zipPath, { force: true });
});

describe('downloadCLI', () => {
  it('skips verification when the checksum list is empty', async () => {
    tc.downloadTool.mockResolvedValue(zipPath);
    tc.extractZip.mockResolvedValue('/tmp/tflint');

    const pathToCLI = await downloadCLI('https://example.com/tflint.zip', [], 'v0.50.0');

    expect(pathToCLI).toBe('/tmp/tflint');
    expect(tc.extractZip).toHaveBeenCalledWith(zipPath);
  });

  it('throws on a checksum mismatch', async () => {
    tc.downloadTool.mockResolvedValue(zipPath);
    tc.extractZip.mockResolvedValue('/tmp/tflint');

    await expect(
      downloadCLI('https://example.com/tflint.zip', ['not-the-real-checksum'], 'v0.50.0'),
    ).rejects.toThrow(/Mismatched checksum: expected one of not-the-real-checksum, but got/);

    expect(tc.extractZip).not.toHaveBeenCalled();
  });
});

describe('installCLI', () => {
  const target = {
    url: 'https://example.com/tflint.zip',
    version: 'v0.50.0',
    cacheVersion: '0.50.0',
    arch: 'amd64',
  };

  beforeEach(() => {
    tc.downloadTool.mockResolvedValue(zipPath);
    tc.extractZip.mockResolvedValue('/tmp/tflint');
    tc.cacheDir.mockResolvedValue('/toolcache/tflint/0.50.0/amd64');
  });

  it('uses the tool cache when it has the version', async () => {
    tc.find.mockReturnValue('/toolcache/tflint/0.50.0/amd64');

    const pathToCLI = await installCLI({ ...target, checksums: [] });

    expect(pathToCLI).toBe('/toolcache/tflint/0.50.0/amd64');
    expect(tc.find).toHaveBeenCalledWith('tflint', '0.50.0', 'amd64');
    expect(tc.downloadTool).not.toHaveBeenCalled();
  });

  it('downloads and caches on a tool cache miss', async () => {
    tc.find.mockReturnValue('');

    const pathToCLI = await installCLI({ ...target, checksums: [] });

    expect(pathToCLI).toBe('/toolcache/tflint/0.50.0/amd64');
    expect(tc.cacheDir).toHaveBeenCalledWith('/tmp/tflint', 'tflint', '0.50.0', 'amd64');
  });

  // A tool cache entry is an extracted copy, which the archive checksums can't verify.
  it('downloads and verifies when checksums are given, ignoring the tool cache', async () => {
    tc.find.mockReturnValue('/toolcache/tflint/0.50.0/amd64');

    const pathToCLI = await installCLI({ ...target, checksums: [await fileSHA256(zipPath)] });

    expect(pathToCLI).toBe('/tmp/tflint');
    expect(tc.find).not.toHaveBeenCalled();
    expect(tc.cacheDir).not.toHaveBeenCalled();
  });

  it('throws on a checksum mismatch even when the tool cache has the version', async () => {
    tc.find.mockReturnValue('/toolcache/tflint/0.50.0/amd64');

    await expect(installCLI({ ...target, checksums: ['not-the-real-checksum'] })).rejects.toThrow(
      /Mismatched checksum/,
    );
  });
});
