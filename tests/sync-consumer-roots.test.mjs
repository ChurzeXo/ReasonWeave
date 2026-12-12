import test from 'node:test';
import assert from 'node:assert/strict';
import { parseConsumerRoots } from '../scripts/consumer-roots.mjs';

test('consumer roots use the platform delimiter and preserve Windows drive colons', () => {
  assert.deepEqual(
    parseConsumerRoots('C:\\Users\\alice\\one;D:\\work\\two', ';'),
    ['C:\\Users\\alice\\one', 'D:\\work\\two'],
  );
});

test('consumer roots support POSIX colon-delimited paths', () => {
  assert.deepEqual(
    parseConsumerRoots('/Users/alice/one:/opt/work/two', ':'),
    ['/Users/alice/one', '/opt/work/two'],
  );
});

test('consumer roots trim and discard empty entries', () => {
  assert.deepEqual(parseConsumerRoots(' ; C:\\one ; ; D:\\two ; ', ';'), [
    'C:\\one',
    'D:\\two',
  ]);
  assert.deepEqual(parseConsumerRoots('', ';'), []);
});
