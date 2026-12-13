/**
 * Normalize every tracked (and untracked, non-ignored) text file's
 * working-tree copy to CRLF, matching `.gitattributes`
 * (`* text=auto eol=crlf`). The index stays LF, so this produces no content
 * diff with core.autocrlf=true.
 *
 * Use this when `tests/unit/line-endings.test.js` reports offenders:
 *   node scripts/normalize-crlf.mjs
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)

const TEXT_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.json', '.md', '.css', '.html', '.yml', '.yaml', '.txt'
])

let converted = 0
let skipped = 0

for (const file of files) {
  const dot = file.lastIndexOf('.')
  const extension = dot === -1 ? '' : file.slice(dot).toLowerCase()
  if (!TEXT_EXTENSIONS.has(extension)) continue

  const target = `${root}/${file}`
  let content
  try {
    content = readFileSync(target, 'utf8')
  } catch {
    skipped += 1
    continue
  }

  const normalized = content.replace(/\r\n?/g, '\n').replace(/\n/g, '\r\n')
  if (normalized !== content) {
    writeFileSync(target, normalized)
    converted += 1
  }
}

console.log(JSON.stringify({ converted, skipped, total: files.length }))
