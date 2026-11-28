import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  cleanupTemporaryRoot,
  packageName,
  runNpm,
  verifyInstalledPackage,
} from './package-smoke-common.mjs';

const exactVersion = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const publishedVersion = process.env.MCP_PUBLISHED_VERSION;
if (!publishedVersion || !exactVersion.test(publishedVersion)) {
  throw new Error('MCP_PUBLISHED_VERSION must be an exact SemVer package version.');
}

const temporaryRoot = mkdtempSync(join(tmpdir(), 'binance-research-pro-published-'));
const consumerDirectory = join(temporaryRoot, 'consumer');
const runtimeDataDirectory = join(temporaryRoot, 'runtime-data');

try {
  mkdirSync(consumerDirectory, { recursive: true });
  writeFileSync(
    join(consumerDirectory, 'package.json'),
    JSON.stringify({ name: 'binance-research-pro-published-smoke', private: true }, null, 2),
  );

  const packageSpec = `${packageName}@${publishedVersion}`;
  runNpm(['install', '--ignore-scripts', '--no-audit', '--no-fund', packageSpec], {
    cwd: consumerDirectory,
    env: {
      ...process.env,
      npm_config_cache: join(temporaryRoot, 'npm-cache'),
    },
  });

  const installedPackageRoot = join(consumerDirectory, 'node_modules', ...packageName.split('/'));
  const installedMetadata = JSON.parse(
    readFileSync(join(installedPackageRoot, 'package.json'), 'utf8'),
  );
  if (installedMetadata.version !== publishedVersion) {
    throw new Error(
      `Installed package version ${installedMetadata.version} does not match ${publishedVersion}.`,
    );
  }

  verifyInstalledPackage(consumerDirectory, runtimeDataDirectory, 'Published');
  console.log(`Published package smoke test passed: ${packageSpec}`);
} finally {
  cleanupTemporaryRoot(temporaryRoot);
}
