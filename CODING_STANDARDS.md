# Coding standards

For the review agent. These need judgement; `test/repo-rules.test.ts` already enforces the mechanical rules (no HTML string sinks in the view, no network URLs in the view, server listens on `127.0.0.1`), so do not re-check those by hand.

- Name things with GLOSSARY.md's terms in code names, comments, UI text, commits and issues.
- Use each glossary term only in its glossary meaning: "star" is a file, "planet" is a connected file in the solar system.
- Use the glossary term wherever the glossary lists an _Avoid_ word for it (e.g. "connection", not "link" or "edge").
- Write everything in the repo and on GitHub in English.
- Take colours from the single place they are defined (listed in `docs/COLOURS.md`); reference it instead of repeating a colour literal.
- Match the surrounding code's style.
- Test external behaviour at the agreed seams: code reader (fixture in, galaxy data out), server (HTTP), view (the smoke test).
- For a behaviour change, state in the PR or commit that its test was seen failing first.
