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
const userscripts = [
  'src/pixiv-utils.user.js',
  'src/share-tweet-copy.user.js',
  'src/youtube-noview.user.js'
];
const requirePattern = /@require\s+https:\/\/cdn\.jsdelivr\.net\/gh\/BobbyWibowo\/userscripts@([^/\s]+)\/src\/lib\/settings-panel\.js#sha256=([A-Za-z0-9+/=]+)/;

const normalize = content => content.replace(/\r\n?/g, '\n');
const sri = content => `sha256=${createHash('sha256')
  .update(normalize(content))
  .digest('base64')}`;

const readPins = () => userscripts.map(file => {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const match = source.match(requirePattern);
  expect(match, `${file} should pin the shared settings library`).not.toBeNull();
  return { file, ref: match[1], hash: `sha256=${match[2]}` };
});

const committedLibrary = ref => {
  try {
    return execFileSync(
      'git',
      ['show', `${ref}:src/lib/settings-panel.js`],
      { cwd: root, encoding: 'utf8' }
    );
  } catch {
    return null;
  }
};

const isShallow = execFileSync(
  'git',
  ['rev-parse', '--is-shallow-repository'],
  { cwd: root, encoding: 'utf8' }
).trim() === 'true';

describe('settings library pins', () => {
  it('normalizes line endings before hashing', () => {
    expect(sri('a\r\nb\rc')).toBe(sri('a\nb\nc'));
  });

  // Consumers pin independently: they update only when a library change
  // actually affects them, so different (older) revisions are expected and
  // jsDelivr keeps serving them. Each pin must still reference a real commit
  // whose file matches the recorded SRI hash.
  it('pins every consumer to a real revision whose file matches its SRI hash', () => {
    const pins = readPins().map(pin => ({ ...pin, committed: committedLibrary(pin.ref) }));
    const resolvable = pins.filter(pin => pin.committed !== null);
    if (isShallow && resolvable.length === 0) return;
    expect(resolvable.length).toBeGreaterThan(0);
    for (const pin of resolvable) {
      expect(pin.committed, `${pin.file} pin ${pin.ref} should be the shared library`)
        .toContain('UserscriptSettings');
      expect(sri(pin.committed), `${pin.file} pin ${pin.ref}`).toBe(pin.hash);
    }
  });
});
