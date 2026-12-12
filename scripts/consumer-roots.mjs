import path from 'node:path';

/** Split LAB_CONSUMER_ROOTS using the host OS path-list delimiter. */
export function parseConsumerRoots(rawRoots, delimiter = path.delimiter) {
  return String(rawRoots || '')
    .split(delimiter)
    .map((root) => root.trim())
    .filter(Boolean);
}
