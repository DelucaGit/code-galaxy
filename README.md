# Code Galaxy

A tool for *seeing* how a codebase fits together: every file is a star, every import a connection, and clicking a star shows what is inside it.

The spec is the issue labelled `ready-for-agent`; the planning map behind it is the closed issue labelled `wayfinder:map`.

## Run it

Requires Node.js 20 or later.

```sh
npm install
npm run build
npm link            # once: makes the `code-galaxy` command available
cd path/to/your/project
npx code-galaxy     # or: code-galaxy [folder]
```

Without `npm link`, run `node path/to/code-galaxy/dist/cli.js [folder]`. The command reads the code, starts a local server on `127.0.0.1` and opens the galaxy in your browser. Nothing leaves your computer: the view's libraries are bundled and served locally. Set `CODE_GALAXY_NO_OPEN=1` to skip opening the browser.

To hide things, add a `.galaxignore` to the project root. Lines starting with `pkg:` (e.g. `pkg:lodash`) or `@` (e.g. `@types/*`) hide packages; every other line hides files and folders, in `.gitignore` syntax.

## Develop

Which command to run when:

- While working: `npm run test:fast` (everything except the view smoke test, a few seconds)
- Before committing: `npm run check` (typecheck, build and the full suite, in that order; CI runs the same steps)

- `npm test`: the full Vitest suite (code reader tests plus a headless smoke test of the view, which uses an installed Chrome or Edge)
  - The smoke test fails if no browser is found. Set `CODE_GALAXY_BROWSER` to a Chromium-based browser executable to use another browser, or `CODE_GALAXY_SKIP_VIEW_TESTS=1` to skip the view tests on purpose.
- `npm run typecheck`: TypeScript for the command and the view
- `npm run build`: `tsc` for the command into `dist/`, esbuild for the view into `dist/view/`

Glossary: [GLOSSARY.md](GLOSSARY.md)

Colours: what each colour in the view means and where it is defined, [docs/COLOURS.md](docs/COLOURS.md)
