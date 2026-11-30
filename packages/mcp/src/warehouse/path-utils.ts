import { existsSync, realpathSync } from 'node:fs';
import { basename, extname, isAbsolute, relative, resolve, sep } from 'node:path';

const SAFE_PARTITION_VALUE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** Keep user-controlled partition values portable and out of SQL/path syntax. */
export function validatePartitionValue(value: string, field: string): string {
  const trimmed = value.trim();
  if (!SAFE_PARTITION_VALUE.test(trimmed) || trimmed === '.' || trimmed === '..') {
    throw new Error(
      `${field} must be 1-100 characters using letters, numbers, dot, underscore or hyphen.`,
    );
  }
  return trimmed;
}

export function partitionSegment(key: string, value: string): string {
  return `${key}=${validatePartitionValue(value, key)}`;
}

export function isPathInside(path: string, root: string): boolean {
  const pathDifference = relative(root, path);
  return (
    pathDifference === '' ||
    (!pathDifference.startsWith(`..${sep}`) &&
      pathDifference !== '..' &&
      !isAbsolute(pathDifference))
  );
}

export function isStrictSubpath(path: string, root: string): boolean {
  return relative(root, path) !== '' && isPathInside(path, root);
}

const ISO_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|([+-])(\d{2}):(\d{2}))$/i;

function parseIsoTimestamp(value: string, field: string): number {
  const match = ISO_TIMESTAMP.exec(value);
  if (match === null) {
    throw new Error(`${field} must be a valid ISO-8601 timestamp.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offsetHour = match[8] === undefined ? 0 : Number(match[8]);
  const offsetMinute = match[9] === undefined ? 0 : Number(match[9]);
  const calendar = new Date(0);
  calendar.setUTCFullYear(year, month - 1, day);
  const validComponents =
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= 31 &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59 &&
    offsetHour <= 23 &&
    offsetMinute <= 59 &&
    calendar.getUTCFullYear() === year &&
    calendar.getUTCMonth() === month - 1 &&
    calendar.getUTCDate() === day;
  const timestamp = validComponents ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(timestamp)) {
    throw new Error(`${field} must be a valid ISO-8601 timestamp.`);
  }
  return timestamp;
}

export function validateTimeWindow(window: {
  startTime?: string | undefined;
  endTime?: string | undefined;
}): void {
  const startMs =
    window.startTime === undefined ? undefined : parseIsoTimestamp(window.startTime, 'startTime');
  const endMs =
    window.endTime === undefined ? undefined : parseIsoTimestamp(window.endTime, 'endTime');
  if (startMs !== undefined && endMs !== undefined && startMs > endMs) {
    throw new Error('startTime must not be later than endTime.');
  }
}

/** Resolve symlinks before checking roots so an import cannot escape through a junction. */
export function resolveAllowedImportPath(inputPath: string, allowedRoots: string[]): string {
  const resolvedPath = resolve(inputPath);
  if (!existsSync(resolvedPath)) throw new Error(`Import file does not exist: ${resolvedPath}`);

  const realPath = realpathSync(resolvedPath);
  const allowed = allowedRoots.some((root) => {
    if (!existsSync(root)) return false;
    return isPathInside(realPath, realpathSync(root));
  });
  if (!allowed) {
    throw new Error(`Import path is outside WAREHOUSE_IMPORT_ROOTS: ${allowedRoots.join(', ')}`);
  }
  return realPath;
}

export function inferFileExtension(pathOrUrl: string): string {
  return extname(basename(pathOrUrl)).toLowerCase();
}

export function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}
