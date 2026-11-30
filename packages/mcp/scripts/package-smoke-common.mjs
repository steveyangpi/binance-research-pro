import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import packageMetadata from '../package.json' with { type: 'json' };

export const projectRoot = fileURLToPath(new URL('..', import.meta.url));
export const packageName = packageMetadata.name;

const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const bundledNpmCliPath = join(
  dirname(process.execPath),
  'node_modules',
  'npm',
  'bin',
  'npm-cli.js',
);
const npmCliPath =
  process.env.npm_execpath ?? (existsSync(bundledNpmCliPath) ? bundledNpmCliPath : undefined);

const SCRUBBED_SMOKE_ENV_VARS = [
  'BINANCE_ACCOUNT_PROFILES_PATH',
  'BINANCE_CACHE_DB_PATH',
  'WAREHOUSE_PARQUET_ROOT',
  'WAREHOUSE_METADATA_DB_PATH',
  'WAREHOUSE_TEMP_DIR',
  'WAREHOUSE_IMPORT_ROOTS',
  'NODE_AUTH_TOKEN',
  'NPM_TOKEN',
  'GITHUB_TOKEN',
  'NPM_CONFIG_USERCONFIG',
  'npm_config_userconfig',
];

export function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? projectRoot,
    env: options.env ?? process.env,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(
      [`Command failed: ${command} ${args.join(' ')}`, result.stdout?.trim(), result.stderr?.trim()]
        .filter(Boolean)
        .join('\n'),
    );
  }
  return result.stdout;
}

export function runNpm(args, options = {}) {
  if (npmCliPath) return run(process.execPath, [npmCliPath, ...args], options);
  if (process.platform === 'win32') {
    throw new Error('Unable to locate npm-cli.js for a shell-free package smoke test.');
  }
  return run(npmCommand, args, options);
}

export function verifyInstalledPackage(consumerDirectory, runtimeDataDirectory, label) {
  const installedPackageRoot = join(consumerDirectory, 'node_modules', ...packageName.split('/'));
  const installedEntry = join(installedPackageRoot, 'dist', 'index.js');
  const installedCli = join(
    consumerDirectory,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'binance-research-pro-mcp.cmd' : 'binance-research-pro-mcp',
  );
  for (const requiredPath of [installedEntry, installedCli]) {
    if (!existsSync(requiredPath)) throw new Error(`${label} package is missing ${requiredPath}`);
  }

  const smokeEnvironment = {
    ...process.env,
    MCP_TEST_COMMAND: process.platform === 'win32' ? process.execPath : installedCli,
    MCP_TEST_ARGS_JSON: JSON.stringify(process.platform === 'win32' ? [installedEntry] : []),
    MCP_TEST_PRESERVE_DATA_DIR: 'true',
    BINANCE_RESEARCH_DATA_DIR: runtimeDataDirectory,
  };
  for (const name of SCRUBBED_SMOKE_ENV_VARS) delete smokeEnvironment[name];

  run(process.execPath, [join(projectRoot, 'scripts', 'mcp-smoke-test.mjs')], {
    cwd: consumerDirectory,
    env: smokeEnvironment,
  });

  const expectedMetadataPath = join(runtimeDataDirectory, 'warehouse', 'metadata.sqlite');
  if (!existsSync(expectedMetadataPath)) {
    throw new Error(`${label} MCP did not create its metadata database at ${expectedMetadataPath}`);
  }
}

export function cleanupTemporaryRoot(temporaryRoot) {
  const resolvedRoot = resolve(tmpdir());
  const resolvedTarget = resolve(temporaryRoot);
  const diff = relative(resolvedRoot, resolvedTarget);
  if (diff !== '' && diff !== '..' && !diff.startsWith(`..${sep}`) && !isAbsolute(diff)) {
    rmSync(resolvedTarget, { recursive: true, force: true });
  }
}
