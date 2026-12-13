import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = execFileSync(
  'git',
  ['rev-parse', '--show-toplevel'],
  { encoding: 'utf8' }
).trim();
const libraryPath = path.join(root, 'src/lib/settings-panel.js');
const userscripts = [
  'src/pixiv-utils.user.js',
  'src/share-tweet-copy.user.js'
];
const requirePattern = /@require\s+https:\/\/cdn\.jsdelivr\.net\/gh\/BobbyWibowo\/userscripts@([^/\s]+)\/src\/lib\/settings-panel\.js#sha256=([A-Za-z0-9+/=]+)/;

const normalize = content => content.replace(/\r\n?/g, '\n');
const sri = content => `sha256=${createHash('sha256')
  .update(normalize(content))
  .digest('base64')}`;

const pinned = userscripts.map(file => {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const match = source.match(requirePattern);
  expect(match, `${file} should pin the shared settings library`).not.toBeNull();
  return { file, ref: match[1], hash: `sha256=${match[2]}` };
});

const isShallow = execFileSync(
  'git',
  ['rev-parse', '--is-shallow-repository'],
  { cwd: root, encoding: 'utf8' }
).trim() === 'true';
const hasPinnedRevision = (() => {
  try {
    execFileSync('git', ['cat-file', '-e', `${pinned[0].ref}^{commit}`], {
      cwd: root,
      stdio: 'ignore'
    });
    return true;
  } catch {
    return false;
  }
})();

describe('settings library pins', () => {
  it('keeps every consumer on the same immutable library revision', () => {
    expect(new Set(pinned.map(entry => entry.ref)).size).toBe(1);
    expect(new Set(pinned.map(entry => entry.hash)).size).toBe(1);
  });

  it('normalizes line endings before hashing', () => {
    expect(sri('a\r\nb\rc')).toBe(sri('a\nb\nc'));
  });

  it.skipIf(isShallow && !hasPinnedRevision)('matches the pinned revision, working tree, and SRI hash', () => {
    const [{ ref, hash }] = pinned;
    const committed = execFileSync(
      'git',
      ['show', `${ref}:src/lib/settings-panel.js`],
      { cwd: root, encoding: 'utf8' }
    );
    const working = fs.readFileSync(libraryPath, 'utf8');
    expect(sri(committed)).toBe(hash);
    expect(sri(working)).toBe(hash);
    expect(committed.match(/const VERSION = '([^']+)'/)?.[1]).toBe('0.1.11');
  });
});
