---
name: gitignore-hygiene
description: Keep a project's .gitignore grown, not scaffolded — every entry earns its place by ignoring something the project produces, with its producer named. Checks a repo (live, declared, dead, doubled entries; generated-looking untracked paths), adds an entry with its reason when a producer arrives, removes dead ones on the user's yes, and keeps per-user items (scratch files, OS droppings, Claude's local settings) in git's global excludes file instead. Use when a .gitignore entry is added, questioned or cleaned up, when a project gains a build step, cache or tool that writes files, when untracked generated files appear, or when the user asks to tidy, audit or check .gitignore.
---

# gitignore-hygiene — entries that earn their place

A project's `.gitignore` starts with what the project produces, nothing
else, and grows only when something new produces files (a build step
brings `/dist/`, a cached lint `.eslintcache`). Like a cSpell dictionary,
not like a template.

## Two homes for an ignore

- **The project's `.gitignore`**: what this project's tools produce
  (`node_modules/`, the uncommitted lockfile, `/dist/`, caches, hook
  runners). Committed, so every clone gets it.
- **The global excludes file**, `~/.config/git/ignore` (git's default; it
  needs no `core.excludesFile`): what the user and the machine produce in
  any repo: the house scratch conventions (`&*`, `-*`, `temp/` …), Windows
  Explorer droppings, `.claude/settings.local.json`. Never copy these into a
  project.

## The reason line

Each block (lines with no blank line between) carries one reason line
naming its producer: `# <producer>: <why>`. Git allows comments only on
their own line, so the reason sits above its entries:

```gitignore
# npm: installed packages
node_modules/

# house convention: the lockfile is not committed (solo repos)
package-lock.json
```

## The check

`node scripts/check.mjs [repoRoot] [--json]` (this skill's directory; zero
dependencies beyond git; tests in `scripts/check.test.mjs`). Per entry:

- **live**: it decides that some path in the work tree is ignored (asked of
  git itself: `ls-files --ignored` then `check-ignore --verbose`);
- **declared**: its block has a reason line, so it may wait for its
  producer (a `/dist/` before the first build);
- **dead**: neither.

It also notes entries given twice and entries the global file already
holds, and suggests untracked paths that look generated (`dist/`, `build/`,
`coverage/`, caches, `*.log`, `*.tsbuildinfo`). It exits 1 on a dead or
doubled entry, so a project may run it in a script or hook.

## Workflow

1. Run the check; show its report.
2. **Dead entries**: list them with their lines; remove only on the user's
   yes, by exact line, never the whole file rewritten.
3. **Doubled or globally held entries**: propose removing the project's copy.
4. **Suggestions**: propose an entry under a reason line naming the tool
   that writes it; add it with the user's yes.
5. **A new producer in a change** (a build step, a cache, a tool's output
   folder): add its entry and reason line in the same change, and say so.
6. **A per-user item** (scratch, OS, editor-local): it goes to the global
   file, not the project.
7. Re-run the check: it must exit 0.

A project is brought under this skill when the user says; others keep their
files as they are until then.
