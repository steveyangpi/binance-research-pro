import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  cleanupTemporaryRoot,
  projectRoot,
  runNpm,
  verifyInstalledPackage,
} from './package-smoke-common.mjs';

const temporaryRoot = mkdtempSync(join(tmpdir(), 'binance-research-pro-package-'));
const packageDirectory = join(temporaryRoot, 'package');
const consumerDirectory = join(temporaryRoot, 'consumer');
const cacheDirectory = join(temporaryRoot, 'npm-cache');
const runtimeDataDirectory = join(temporaryRoot, 'runtime-data');

try {
  mkdirSync(packageDirectory, { recursive: true });
  mkdirSync(consumerDirectory, { recursive: true });
  mkdirSync(cacheDirectory, { recursive: true });
  writeFileSync(
    join(consumerDirectory, 'package.json'),
    JSON.stringify({ name: 'binance-research-pro-package-smoke', private: true }, null, 2),
  );

  const packOutput = runNpm(
    ['pack', '--json', '--ignore-scripts', '--pack-destination', packageDirectory],
    { cwd: projectRoot },
  );
  const packed = JSON.parse(packOutput);
  const tarballPath = join(packageDirectory, packed[0].filename);
  if (!existsSync(tarballPath)) throw new Error(`npm pack did not create ${tarballPath}`);
  if (!packed[0].files?.some((file) => file.path === 'npm-shrinkwrap.json')) {
    throw new Error('Packed package is missing npm-shrinkwrap.json.');
  }

  runNpm(['install', '--ignore-scripts', '--no-audit', '--no-fund', tarballPath], {
    cwd: consumerDirectory,
    env: { ...process.env, npm_config_cache: cacheDirectory },
  });
  verifyInstalledPackage(consumerDirectory, runtimeDataDirectory, 'Packed');
  console.log(`Package smoke test passed: ${packed[0].filename}`);
} finally {
  cleanupTemporaryRoot(temporaryRoot);
}
