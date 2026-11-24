# gitignore-hygiene

A Claude Code skill that keeps a project's `.gitignore` grown rather than
scaffolded: each entry ignores something the project produces, under a
reason line naming the producer, and per-user items live in git's global
excludes file (`~/.config/git/ignore`) instead.

`scripts/check.mjs` reports every entry as live, declared or dead, notes
entries given twice or held by the global file, suggests untracked paths
that look generated, and exits 1 on a dead or doubled entry:

```sh
node scripts/check.mjs path/to/repo
node --test scripts/check.test.mjs
```

See `SKILL.md` for the workflow.
