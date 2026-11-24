import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { check, parseIgnore } from './check.mjs'

const script = fileURLToPath(new URL('check.mjs', import.meta.url))

function makeRepo(files, globalIgnore = '') {
  const root = mkdtempSync(path.join(tmpdir(), 'gitignore-hygiene-'))
  execFileSync('git', ['init', '-q'], { cwd: root })
  const globalFile = path.join(root, '..', `${path.basename(root)}.global-ignore`)
  writeFileSync(globalFile, globalIgnore)
  execFileSync('git', ['config', 'core.excludesFile', globalFile], { cwd: root })
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    writeFileSync(path.join(root, name), text)
  }
  return root
}

function states(root) {
  return Object.fromEntries(check(root).entries.map(({ pattern, state }) => [pattern, state]))
}

test('a reason line declares its whole block, a blank line ends it', () => {
  const entries = parseIgnore(
    '# npm: installed packages\nnode_modules/\npackage-lock.json\n\n/dist/\n# not a reason\n.eslintcache\n'
  )
  assert.deepEqual(
    entries.map(({ isDeclared, line, pattern }) => [pattern, line, isDeclared]),
    [
      ['node_modules/', 2, true],
      ['package-lock.json', 3, true],
      ['/dist/', 5, false],
      ['.eslintcache', 7, false],
    ]
  )
})

test('an entry is live, declared or dead', () => {
  const root = makeRepo({
    '.gitignore': '# npm: installed packages\nnode_modules/\n\n# tsc: the build\n/dist/\n\n/coverage/\n*.bak\n',
    'node_modules/a/index.js': '',
    'note.bak': '',
  })
  assert.deepEqual(states(root), {
    '*.bak': 'live',
    '/coverage/': 'dead',
    '/dist/': 'declared',
    'node_modules/': 'live',
  })
  assert.equal(check(root).isClean, false)
})

test('a clean file passes, and the command exits 0', () => {
  const root = makeRepo({
    '.gitignore': '# npm: installed packages\nnode_modules/\n',
    'node_modules/a.js': '',
  })
  assert.equal(check(root).isClean, true)
  const output = execFileSync(process.execPath, [script, root], { encoding: 'utf8' })
  assert.match(output, /every entry earns its place/u)
})

test('a dead entry makes the command exit 1', () => {
  const root = makeRepo({ '.gitignore': '/coverage/\n' })
  assert.throws(
    () => execFileSync(process.execPath, [script, root], { encoding: 'utf8', stdio: 'pipe' }),
    (error) => error.status === 1 && /dead/u.test(String(error.stdout))
  )
})

test('an entry given twice fails, and an entry the global file holds is noted', () => {
  const root = makeRepo(
    {
      '.gitignore': '# npm: installed packages\nnode_modules/\nnode_modules/\n\n# scratch: temp\n-*\n',
      'node_modules/a.js': '',
    },
    '-*\n'
  )
  const result = check(root)
  const doubled = result.entries.filter(({ duplicateOf }) => duplicateOf !== undefined)
  assert.deepEqual(doubled.map(({ line }) => line), [3])
  assert.deepEqual(
    result.entries.filter(({ isGlobal }) => isGlobal).map(({ pattern }) => pattern),
    ['-*']
  )
  assert.equal(result.isClean, false)
})

test('the project entry decides a path both files ignore; the global alone decides the rest', () => {
  const root = makeRepo({ '.gitignore': 'Thumbs.db\n', 'Thumbs.db': '' }, 'Thumbs.db\n')
  assert.deepEqual(states(root), { 'Thumbs.db': 'live' })
  const rootGlobalOnly = makeRepo({ '.gitignore': '/coverage/\n', 'Thumbs.db': '' }, 'Thumbs.db\n')
  assert.deepEqual(states(rootGlobalOnly), { '/coverage/': 'dead' })
})

test('untracked generated-looking paths are suggested', () => {
  const root = makeRepo({
    '.gitignore': '',
    'coverage/lcov.info': '',
    'debug.log': '',
    'dist/index.js': '',
    'src/a.ts': '',
  })
  assert.deepEqual(check(root).suggested.toSorted(), ['coverage/', 'debug.log', 'dist/'])
})

test('a repository without a .gitignore is clean', () => {
  const root = makeRepo({ 'a.txt': '' })
  assert.deepEqual(check(root), { entries: [], isClean: true, suggested: [] })
})
