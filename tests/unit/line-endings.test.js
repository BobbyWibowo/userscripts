import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = execFileSync(
  'git',
  ['rev-parse', '--show-toplevel'],
  { encoding: 'utf8' }
).trim();

const CHECKED_DIRECTORIES = ['src', 'tests'];
const CHECKED_ROOT_FILES = ['README.md'];
const TEXT_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.css', '.html', '.md', '.json', '.yml', '.yaml'
]);

const collectFiles = directory => {
  const results = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(target));
      continue;
    }
    if (TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      results.push(target);
    }
  }
  return results;
};

describe('line endings', () => {
  it('keeps source, test, and fixture files CRLF-only (see .gitattributes)', () => {
    const files = [
      ...CHECKED_DIRECTORIES.flatMap(directory => collectFiles(path.join(root, directory))),
      ...CHECKED_ROOT_FILES.map(file => path.join(root, file)).filter(file => fs.existsSync(file))
    ];

    const offenders = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      if (content.length === 0) continue;
      const bareLf = /(?<!\r)\n/.test(content);
      const hasCrlf = content.includes('\r\n');
      if (bareLf || !hasCrlf) {
        offenders.push(path.relative(root, file).replace(/\\/g, '/'));
      }
    }

    expect(offenders).toEqual([]);
  });
});
