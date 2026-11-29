# Research: Which tool should read the code?

Ticket: [#2](https://github.com/DelucaGit/code-galaxy/issues/2) (under the map [#1](https://github.com/DelucaGit/code-galaxy/issues/1)). Investigated 2026-11-29.

## Recommendation

**Use `ts-morph` to read the codebase in the MVP.** It is the only one of the compared tools that gives everything the galaxy needs in a single pass:

- **stars** (the files in the project),
- **connections** (imports, with `@/` aliases already resolved),
- **labels** (imported names plus their TypeScript types, via the type checker),
- **planets** (what each file exports and what kind of thing it is: function, variable, interface, type and so on).

`ts-morph` is a thin layer on top of the TypeScript Compiler API. It has the same capabilities as the raw API but needs considerably less code. It also bundles its own TypeScript, so it survives the switch to TypeScript 7 (see Risks).

`dependency-cruiser` and `madge` are ruled out as the main tool. They only give which file depends on which, not which names are imported and no types. So they cannot provide labels or planets.

A fast parsing tool like `oxc-parser` (with `oxc-resolver`) is roughly 30 times faster but has no type checker. It is a possible path later, if the galaxy should be drawn immediately and the types filled in afterwards. The MVP does not need it.

With two settings ts-morph works well for this:
1. Pass `compilerOptions: { allowJs: true }` so that `.js`/`.jsx` are always included, even when the project's tsconfig does not have `allowJs`.
2. Filter `node_modules`, `.d.ts` and `.next/` out of the list of stars.

## Comparison

| | TypeScript Compiler API | **ts-morph** | dependency-cruiser | madge | oxc-parser + oxc-resolver |
|---|---|---|---|---|---|
| Stars (files) | yes | yes | yes | yes | yes (own file discovery) |
| Connections (file → file) | yes | yes | yes | yes | yes |
| Imported names | yes | yes | **no** | **no** | yes |
| Types on the names (label) | yes | yes | **no** | **no** | **no** (no type checker) |
| Planets (exports + kind) | yes | yes, easy | no | no | partly (syntax, no types) |
| `@/` aliases from tsconfig | yes | yes | yes (`--ts-config`) | yes (`tsConfig`) | yes (`tsconfig` in the resolver) |
| Barrel files: find the origin | yes (`getAliasedSymbol`) | yes | no (only the connection to the barrel file) | no | no (follow it yourself) |
| `.js`/`.jsx` without types | yes with `allowJs` | yes with `allowJs` | yes | yes | yes |
| Time, approx. 180 files (measured) | ≈ same as ts-morph | ≈ 8 s | ≈ 4 s | not measured | ≈ 0.25 s |
| Amount of own code | large | small | small (but not enough) | small (but not enough) | medium |

## What requires what

### Types on connections and planets require the type checker
The label on a connection should show which data flows, read from the types (see *Data flow* in `GLOSSARY.md`). That requires TypeScript's type checker. Only the Compiler API and ts-morph have it. The TypeScript wiki describes how to create a `Program` with `createProgram` and that "the type checker can be retrieved like `program.getTypeChecker()`" ([Using the Compiler API](https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API)).

dependency-cruiser describes itself as a tool to "Validate and visualise dependencies. With your rules." ([README](https://github.com/sverweij/dependency-cruiser)). Its options are about dependencies at module level, not about individual names ([options-reference](https://github.com/sverweij/dependency-cruiser/blob/main/doc/options-reference.md)). This was confirmed in the run below: for each dependency the JSON output only contains `module`, `resolved`, `dependencyTypes` and similar, no imported names.

madge uses dependency-tree and filing-cabinet to find dependencies, and everything it reports (`.obj()`, `.depends()`, `.circular()` and so on) is at file level ([README](https://github.com/pahen/madge)). The latest npm publish was August 2024.

oxc-parser "Returns ESM information directly" and is "3x faster than swc parser" ([Oxc parser guide](https://oxc.rs/docs/guide/usage/parser.html)). It gives imports and exports with names, but it is a parser and not a type checker. So types cannot be obtained with it.

### ts-morph compared with the raw Compiler API
ts-morph wraps the Compiler API. You load the project with `new Project({ tsConfigFilePath })`, and all files from the tsconfig are then added automatically. You can also override any tsconfig settings with your own `compilerOptions` object ([ts-morph setup](https://ts-morph.com/setup/)). Everything needed is ready-made: `getImportDeclarations()`, `getModuleSpecifierSourceFile()`, `getNamedImports()`, `getExportedDeclarations()` and `getTypeChecker()`. With the raw API you have to walk the AST and look up symbols yourself. It is the same thing but more code, and therefore no advantage for the MVP.

## The special cases in the ticket

All cases below were tried in a small test fixture with an `@/` alias, a barrel file, `.js` with JSDoc and `.jsx`, and on FC Vaxjo Website (see Sanity check).

**Path alias (`@/`).** ts-morph reads `paths` from the tsconfig and resolves `@/components/SiteFooter` to `src/components/SiteFooter.tsx` with `getModuleSpecifierSourceFile()`. dependency-cruiser marks the same dependency with `aliased-tsconfig-paths` and resolves it correctly. Note that dependency-cruiser "only looks at the `compilerOptions` key in the tsconfig.json" ([options-reference](https://github.com/sverweij/dependency-cruiser/blob/main/doc/options-reference.md)).

**Next.js app router.** The reading itself needs nothing special: `page.tsx`, `layout.tsx` and `route.ts` are ordinary modules. But Next.js imports them from the outside, by file-name convention ([Project structure](https://nextjs.org/docs/app/getting-started/project-structure)), so in the galaxy they become stars that no connections go *to*. The galaxy should recognise them by file name (page, layout, route, loading, error, not-found, template, default) and show them as entry points. They should not look like abandoned files. Two more things:
- The Next.js tsconfig has `.next/types/**/*.ts` in `include`, so ts-morph picks up generated files. They must be filtered out of the stars (this showed up in the run: `.next\types\validator.ts`).
- Folders like `(group)`, `_private`, `[slug]` and `@slot` are only folder names for the reader. They do not affect the imports.

**`.js`/`.jsx` without types.** Without `allowJs`, JS files do not end up in the program at all. In the test, the planet list crashed when `allowJs: false` was set. The solution is to always pass `compilerOptions: { allowJs: true }` (allowed according to [ts-morph setup](https://ts-morph.com/setup/)). Then the JS files are included, and the type checker infers what it can: `format(s)` with JSDoc `@param {string}` became `string -> string`, and `VERSION = 3` became `3`. Props without types become `any`, and then the label only shows the name.

**Re-exports and barrel files.** For `import { loadUser } from "@/lib"` the connection points to the barrel file `src/lib/index.ts`. Via the symbol (`getSymbolAtLocation(...).getAliasedSymbol()`) ts-morph also gives the origin, `src/lib/user.ts`. This also holds for `export *` and renamed `export { format as formatName } from "./fmt.js"`. `getExportedDeclarations()` on the barrel file lists the re-exported declarations with their real origin file. So the galaxy can choose to draw the connection to the barrel file, directly to the origin, or both. That is a decision for the spec, not a limitation of the tool. Type-only imports (`import type`) are visible with `isTypeOnly()`.

**Speed.** Measured on an ordinary Windows computer (see Sanity check). ts-morph takes a few seconds, and most of it is start-up when the type checker loads `@types/react` and similar. The analysis of the files themselves takes 1–2 s. For a local command that runs once and then opens the browser, that is plenty for a few hundred files. If it becomes too slow later, oxc can give stars and connections in under a second, and the types can be filled in afterwards.

## Sanity check on real projects (read-only)

The scripts lived in a separate folder outside the projects. Nothing was written in the projects (checked with `git status`).

| Project | Tool | Files | Connections (within the project) | Time |
|---|---|---|---|---|
| FC Vaxjo Website (Next.js 16, `@/` alias), 26 files in `src` | ts-morph 28 | 37 (incl. `.next/types`) | 59 | 5.4 s loading + 0.9 s analysis |
| | dependency-cruiser 18.9 | 35 | – | 2.6 s (25 s without `--do-not-follow node_modules`) |
| | oxc-parser 0.160 + oxc-resolver 11 | 26 | 50 | 0.06 s |
| FC Vaxjo Mobile App `UI` (Expo, ~180 files) | ts-morph | 181 | 634 | 6.1 s + 2.0 s |
| | dependency-cruiser | – | – | 4.2 s |
| | oxc | 177 | 627 | 0.25 s |

Examples of labels that ts-morph gave directly in FC Vaxjo Website:
- `layout.tsx ← @/lib/site :: site: { name: string; url: string; founded: string; ... }`
- planet `MatchList` in `MatchList.tsx`: `params: { matches: ClubMatch[]; emptyMessage?: string } -> React...`

Lessons from the run:
- An imported component shows the type `typeof SiteFooter`. For a readable label, take the type of the first parameter (props) from `getCallSignatures()` instead.
- `getTypeText` without an enclosing node prints long `import("C:/...").User`. Pass a node and suitable `TypeFormatFlags` for short names.
- dependency-cruiser without `--do-not-follow node_modules` went through 1,923 modules.

## Risks

- **TypeScript 7.** TS 7.0 (July 2026) is written in Go and "does not ship with an API". 7.1 is expected to come with "a new (and different) API". For tools that need the old API there is `@typescript/typescript6`, which "re-exports the TypeScript 6.0 API" ([Announcing TypeScript 7.0](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/)). ts-morph 28 bundles its own TypeScript 6.0.2 (`@ts-morph/common`), so it works regardless of which TypeScript version the project being read uses. That is one reason to choose ts-morph over depending on the `typescript` package yourself. ts-morph was last published in April 2026. How it continues after TS 7.1 is unknown.
- **Put the reading behind its own module.** It should take a project folder and output galaxy data (stars, connections with labels, planets). Then the reader can be swapped, for example for oxc plus TS 7.1's API, without affecting the galaxy.
- **Projects without a tsconfig** (pure JS projects). ts-morph can create a `Project` without a tsconfig and add files with a glob. This was not tried here.

## Sources

- TypeScript wiki, Using the Compiler API: https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API
- Announcing TypeScript 7.0 (Microsoft devblog): https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/
- ts-morph setup: https://ts-morph.com/setup/
- dependency-cruiser README and options-reference: https://github.com/sverweij/dependency-cruiser, https://github.com/sverweij/dependency-cruiser/blob/main/doc/options-reference.md
- madge README: https://github.com/pahen/madge
- Oxc parser guide: https://oxc.rs/docs/guide/usage/parser.html
- Next.js Project structure: https://nextjs.org/docs/app/getting-started/project-structure
- Own measurements: ts-morph 28.0.0, dependency-cruiser 18.9.0, oxc-parser 0.160.0, oxc-resolver 11.24.2, Node 24.18, 2026-11-29.
