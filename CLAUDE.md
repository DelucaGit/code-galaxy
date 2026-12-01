# Code Galaxy

- Words: GLOSSARY.md names every concept; use its terms in code, UI text and commits.
- Review: CODING_STANDARDS.md, the rules a change is checked against.
- Colours: docs/COLOURS.md, what each colour means and where it is defined.
- Commands: README.md. Run `npm run test:fast` while working and `npm run check` before committing (CI runs the same).
- Test seams, one per layer:
  - code reader: a fixture project in (`test/fixture.ts`), galaxy data out (`test/code-reader.test.ts`);
  - server: HTTP requests against `startGalaxyServer` (`test/server.test.ts`);
  - view: `test/view.smoke.test.ts`, driven through the hooks in `src/view/smoke-test-hooks.ts`.
- House rules checked mechanically: `test/repo-rules.test.ts`.
- `prototype/` (untracked) belongs to the user; leave it exactly as it is.
- Gotchas, environment, worktrees, TDD reporting and design decisions: docs/agents.md.

## Agent skills

### Issue tracker

Issues live in GitHub Issues for DelucaGit/code-galaxy, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels, each named after its role. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
