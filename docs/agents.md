# Notes for agents

What the config files and README do not say. Commands and scripts live in README.md and package.json.

## View smoke test

- It drives an installed Chrome or Edge through playwright-core; nothing is downloaded. README.md lists the variables for another browser (`CODE_GALAXY_BROWSER`) or skipping it (`CODE_GALAXY_SKIP_VIEW_TESTS=1`).
- It runs under software rendering, so it is slow, and slower still when other agents run tests at the same time. `vitest.config.ts` sets the long timeouts; a timeout-only failure that passes when rerun alone is load.
- New smoke-test hooks and `<body>` state attributes go in `src/view/smoke-test-hooks.ts`, where each hook's name and return type say what it reads; `main.ts` installs them once the layout settles (`body[data-galaxy=ready]`).

## Running the command

- `CODE_GALAXY_NO_OPEN=1` starts the server without opening a browser; use it when running `dist/cli.js` from an agent.

## Where things live

- Colours: `src/view/colours.ts` for the starlight, direction and space colours, `src/view/star-kind-style.ts` for star kinds' size and brightness, `src/view/starlight.ts` for how a star is drawn, `src/view/sun.ts` for how the sun is drawn. docs/COLOURS.md maps each one and is updated with every colour change.
- Star kinds: the code reader decides a star's kind in `src/code-reader/star-kind.ts`; the view decides its size and brightness in `STAR_KIND_STYLE` and draws it with `starlightMaker`.
- `readGalaxy` in `src/code-reader/index.ts` is the code reader's only entry point; it returns a `ReadResult` (galaxy, choose-subfolder or no-code).
- The server serves only the files in `VIEW_FILES` (`src/server.ts`): `index.html` and the esbuild bundle `main.js`. New view modules join the bundle; a new served file joins `VIEW_FILES`.

## Writing files on Windows

- Write and change code with the Edit and Write tools. Bash heredocs mangle backslashes and non-ASCII characters such as "·".

## Fresh git worktree

- Run `npm ci` first when `node_modules` is missing or `package-lock.json` differs from the main checkout's.

## TDD

- For a behaviour change, paste the failing test output you saw before the fix into your report, then the passing run.

## Design decisions

- How something looks or behaves is the user's call. Bring open design questions to the user; for visual ones, build a throwaway prototype (`mattpocock-skills:prototype`) so they can see the options.
