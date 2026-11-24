#!/usr/bin/env node
// Checks a repository's .gitignore: every entry earns its place. Zero
// dependencies beyond git itself.
//
// An entry is
//   live      when it decides that some path in the work tree is ignored;
//   declared  when its block (the lines around it, no blank line between)
//             holds a reason line, "# <producer>: <why>";
//   dead      when it is neither: nothing it ignores, no producer named.
// Also reported: entries given twice, entries the global excludes file
// already holds, and untracked paths that look generated (no entry covers
// them yet).
//
// Usage: node check.mjs [repoRoot] [--json]
// Exit code 1 when an entry is dead or given twice; 0 otherwise.

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REASON = /^#\s*[^:\s][^:]*:\s*\S/u
const GENERATED = [
  /(^|\/)(dist|build|out|coverage|\.cache|\.turbo|\.next)\/$/u,
  /\.log$/u,
  /\.tsbuildinfo$/u,
  /(^|\/)\.eslintcache$/u,
]

function git(root, args, input) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
}

// The entries of a .gitignore text, each with its line number and whether
// a reason line stands in its block.
export function parseIgnore(text) {
  const lines = text.split(/\r?\n/u)
  const entries = []
  let block = []
  const close = () => {
    const isDeclared = block.some(({ line }) => REASON.test(line.trim()))
    for (const item of block) {
      if (!item.line.trim().startsWith('#')) {
        entries.push({ isDeclared, line: item.number, pattern: item.line.trim() })
      }
    }
    block = []
  }
  lines.forEach((line, index) => {
    if (line.trim() === '') {
      close()
      return
    }
    block.push({ line, number: index + 1 })
  })
  close()
  return entries
}

function readGlobal(root) {
  let file = ''
  try {
    file = git(root, ['config', '--path', 'core.excludesFile']).trim()
  } catch {
    const base = process.env['XDG_CONFIG_HOME'] ?? path.join(os.homedir(), '.config')
    file = path.join(base, 'git', 'ignore')
  }
  if (file === '' || !existsSync(file)) {
    return new Set()
  }
  return new Set(parseIgnore(readFileSync(file, 'utf8')).map(({ pattern }) => pattern))
}

export function check(root) {
  const file = path.join(root, '.gitignore')
  const entries = existsSync(file) ? parseIgnore(readFileSync(file, 'utf8')) : []
  const ignored = git(root, ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'])
    .split('\0')
    .filter(Boolean)
  const deciding = new Set()
  if (ignored.length > 0) {
    const verdicts = git(root, ['check-ignore', '--verbose', '--non-matching', '-z', '--stdin'], ignored.join('\0'))
      .split('\0')
    for (let index = 0; index + 3 < verdicts.length; index += 4) {
      const [source, lineNumber] = verdicts.slice(index, index + 2)
      if (source !== '' && path.resolve(root, source) === path.resolve(file)) {
        deciding.add(Number(lineNumber))
      }
    }
  }
  const globals = readGlobal(root)
  const seen = new Map()
  const report = entries.map((entry) => {
    const twice = seen.get(entry.pattern)
    seen.set(entry.pattern, seen.get(entry.pattern) ?? entry.line)
    const isLive = deciding.has(entry.line)
    return {
      ...entry,
      duplicateOf: twice,
      isGlobal: globals.has(entry.pattern),
      isLive,
      state: isLive ? 'live' : entry.isDeclared ? 'declared' : 'dead',
    }
  })
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '--directory', '-z'])
    .split('\0')
    .filter(Boolean)
  const suggested = untracked.filter((item) => GENERATED.some((pattern) => pattern.test(item)))
  const failing = report.filter(({ duplicateOf, state }) => state === 'dead' || duplicateOf !== undefined)
  return { entries: report, isClean: failing.length === 0, suggested }
}

function describe({ entries, isClean, suggested }) {
  const lines = entries.map((entry) => {
    const notes = [
      entry.duplicateOf === undefined ? '' : `given twice (first at line ${String(entry.duplicateOf)})`,
      entry.isGlobal ? 'also in the global excludes file' : '',
    ].filter(Boolean)
    const tail = notes.length > 0 ? `  (${notes.join('; ')})` : ''
    return `  ${entry.state.padEnd(8)} line ${String(entry.line).padStart(3)}  ${entry.pattern}${tail}`
  })
  const suggestions = suggested.map((item) => `  suggest  ${item}  (untracked, looks generated)`)
  const verdict = isClean ? 'every entry earns its place' : 'dead or doubled entries found'
  return [`.gitignore: ${String(entries.length)} entries`, ...lines, ...suggestions, verdict].join('\n')
}

const isMain =
  process.argv[1] !== undefined &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))

if (isMain) {
  const args = process.argv.slice(2)
  const root = path.resolve(args.find((arg) => !arg.startsWith('--')) ?? process.cwd())
  const result = check(root)
  console.log(args.includes('--json') ? JSON.stringify(result, undefined, 2) : describe(result))
  process.exitCode = result.isClean ? 0 : 1
}
