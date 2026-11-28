# Research: Vilket verktyg ska läsa koden?

Ticket: [#2](https://github.com/DelucaGit/code-galaxy/issues/2) (under kartan [#1](https://github.com/DelucaGit/code-galaxy/issues/1)). Undersökt 2026-11-29.

## Rekommendation

**Använd `ts-morph` för att läsa kodbasen i MVP:n.** Det är det enda av de jämförda verktygen som ger allt galaxen behöver i ett och samma pass:

- **stjärnor** (filerna i projektet),
- **kopplingar** (importer, där `@/`-alias redan är upplösta),
- **etiketter** (importerade namn plus deras TypeScript-typer, via typkontrollen),
- **planeter** (det varje fil exporterar och vad det är: funktion, variabel, interface, typ och så vidare).

`ts-morph` är ett tunt lager ovanpå TypeScript Compiler API. Det har samma förmåga som det råa API:t men kräver betydligt mindre kod. Det har också egen TypeScript inbakad, så det klarar sig från bytet till TypeScript 7 (se Risker).

`dependency-cruiser` och `madge` faller bort som huvudverktyg. De ger bara vilken fil som beror på vilken, inte vilka namn som importeras och inga typer. Därmed kan de inte ge etiketter eller planeter.

Ett snabbt parsningsverktyg som `oxc-parser` (med `oxc-resolver`) är ungefär 30 gånger snabbare men har ingen typkontroll. Det är en möjlig väg senare, om galaxen ska ritas direkt och typerna fyllas i efteråt. För MVP:n behövs det inte.

Med två inställningar fungerar ts-morph bra för det här:
1. Skicka med `compilerOptions: { allowJs: true }` så att `.js`/`.jsx` alltid kommer med, även när projektets tsconfig inte har `allowJs`.
2. Filtrera bort `node_modules`, `.d.ts` och `.next/` ur listan över stjärnor.

## Jämförelse

| | TypeScript Compiler API | **ts-morph** | dependency-cruiser | madge | oxc-parser + oxc-resolver |
|---|---|---|---|---|---|
| Stjärnor (filer) | ja | ja | ja | ja | ja (egen filsökning) |
| Kopplingar (fil → fil) | ja | ja | ja | ja | ja |
| Importerade namn | ja | ja | **nej** | **nej** | ja |
| Typer på namnen (etikett) | ja | ja | **nej** | **nej** | **nej** (ingen typkontroll) |
| Planeter (exporter + sort) | ja | ja, enkelt | nej | nej | delvis (syntax, inga typer) |
| `@/`-alias från tsconfig | ja | ja | ja (`--ts-config`) | ja (`tsConfig`) | ja (`tsconfig` i resolvern) |
| Barrel-filer: hitta ursprunget | ja (`getAliasedSymbol`) | ja | nej (bara kopplingen till barrel-filen) | nej | nej (följa själv) |
| `.js`/`.jsx` utan typer | ja med `allowJs` | ja med `allowJs` | ja | ja | ja |
| Tid, ca 180 filer (mätt) | ≈ som ts-morph | ≈ 8 s | ≈ 4 s | ej mätt | ≈ 0,25 s |
| Mängd egen kod | stor | liten | liten (men räcker inte) | liten (men räcker inte) | medel |

## Vad som kräver vad

### Typer på kopplingar och planeter kräver typkontrollen
Etiketten på en koppling ska visa vilken data som flödar, utläst från typer (se *Dataflöde* i `GLOSSARY.md`). Det kräver TypeScripts typkontroll (type checker). Bara Compiler API och ts-morph har den. TypeScript-wikin beskriver hur man skapar ett `Program` med `createProgram` och att "the type checker can be retrieved like `program.getTypeChecker()`" ([Using the Compiler API](https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API)).

dependency-cruiser beskriver sig som ett verktyg för att "Validate and visualise dependencies. With your rules." ([README](https://github.com/sverweij/dependency-cruiser)). Inställningarna handlar om beroenden på modulnivå, inte om enskilda namn ([options-reference](https://github.com/sverweij/dependency-cruiser/blob/main/doc/options-reference.md)). Det bekräftades i körningen nedan: JSON-utdatan innehåller för varje beroende bara `module`, `resolved`, `dependencyTypes` och liknande, inga importerade namn.

madge använder dependency-tree och filing-cabinet för att hitta beroenden, och allt det rapporterar (`.obj()`, `.depends()`, `.circular()` och så vidare) är på filnivå ([README](https://github.com/pahen/madge)). Senaste npm-publiceringen var augusti 2024.

oxc-parser "Returns ESM information directly" och är "3x faster than swc parser" ([Oxc parser-guide](https://oxc.rs/docs/guide/usage/parser.html)). Den ger importer och exporter med namn, men det är en parser och inte en typkontroll. Typer går därför inte att få fram med den.

### ts-morph jämfört med det råa Compiler API:t
ts-morph omsluter Compiler API:t. Man laddar projektet med `new Project({ tsConfigFilePath })`, och då läggs alla filer från tsconfig till automatiskt. Man kan även skriva över valfria tsconfig-inställningar med ett eget `compilerOptions`-objekt ([ts-morph setup](https://ts-morph.com/setup/)). Allt som behövs finns färdigt: `getImportDeclarations()`, `getModuleSpecifierSourceFile()`, `getNamedImports()`, `getExportedDeclarations()` och `getTypeChecker()`. Med det råa API:t får man själv gå igenom AST:n och slå upp symboler. Det är samma sak men mer kod, och därför ingen fördel för MVP:n.

## Specialfallen i ticketen

Alla fall nedan provades i en liten testfixtur med `@/`-alias, barrel-fil, `.js` med JSDoc och `.jsx`, och på FC Vaxjo Website (se Sanity-check).

**Path-alias (`@/`).** ts-morph läser `paths` från tsconfig och löser upp `@/components/SiteFooter` till `src/components/SiteFooter.tsx` med `getModuleSpecifierSourceFile()`. dependency-cruiser märker samma beroende med `aliased-tsconfig-paths` och löser upp det rätt. Notera att dependency-cruiser "only looks at the `compilerOptions` key in the tsconfig.json" ([options-reference](https://github.com/sverweij/dependency-cruiser/blob/main/doc/options-reference.md)).

**Next.js app-router.** Själva läsningen kräver inget särskilt: `page.tsx`, `layout.tsx` och `route.ts` är vanliga moduler. Men Next.js importerar dem utifrån, enligt filnamnskonvention ([Project structure](https://nextjs.org/docs/app/getting-started/project-structure)), så i galaxen blir de stjärnor som inga kopplingar går *till*. Galaxen bör känna igen dem på filnamnet (page, layout, route, loading, error, not-found, template, default) och visa dem som startpunkter. De ska inte se ut som övergivna filer. Ytterligare två saker:
- Next.js tsconfig har `.next/types/**/*.ts` i `include`, så ts-morph tar med genererade filer. De måste filtreras bort ur stjärnorna (det syntes i körningen: `.next\types\validator.ts`).
- Mappar som `(group)`, `_private`, `[slug]` och `@slot` är bara mappnamn för läsaren. De påverkar inte importerna.

**`.js`/`.jsx` utan typer.** Utan `allowJs` hamnar JS-filer inte i programmet alls. I testet kraschade planet-listan när `allowJs: false` var satt. Lösningen är att alltid skicka med `compilerOptions: { allowJs: true }` (tillåtet enligt [ts-morph setup](https://ts-morph.com/setup/)). Då kommer JS-filerna med, och typkontrollen härleder det den kan: `format(s)` med JSDoc `@param {string}` blev `string -> string`, och `VERSION = 3` blev `3`. Props utan typer blir `any`, och då visar etiketten bara namnet.

**Re-exports och barrel-filer.** För `import { loadUser } from "@/lib"` pekar kopplingen på barrel-filen `src/lib/index.ts`. Via symbolen (`getSymbolAtLocation(...).getAliasedSymbol()`) ger ts-morph även ursprunget, `src/lib/user.ts`. Det gäller även `export *` och omdöpta `export { format as formatName } from "./fmt.js"`. `getExportedDeclarations()` på barrel-filen listar de omexporterade deklarationerna med deras riktiga ursprungsfil. Galaxen kan alltså välja att rita kopplingen till barrel-filen, direkt till ursprunget, eller båda. Det är ett beslut för specen, inte en begränsning i verktyget. Importer med bara typer (`import type`) syns med `isTypeOnly()`.

**Hastighet.** Mätt på en vanlig Windows-dator (se Sanity-check). ts-morph tar några sekunder, och det mesta är uppstarten när typkontrollen läser in `@types/react` och liknande. Analysen av själva filerna tar 1–2 s. För ett lokalt kommando som körs en gång och sedan öppnar webbläsaren räcker det gott för några hundra filer. Om det blir för långsamt senare kan oxc ge stjärnor och kopplingar på under en sekund, och typerna kan fyllas i efteråt.

## Sanity-check på riktiga projekt (bara läsning)

Skripten låg i en egen mapp utanför projekten. Inget skrevs i projekten (kontrollerat med `git status`).

| Projekt | Verktyg | Filer | Kopplingar (inom projektet) | Tid |
|---|---|---|---|---|
| FC Vaxjo Website (Next.js 16, `@/`-alias), 26 filer i `src` | ts-morph 28 | 37 (inkl. `.next/types`) | 59 | 5,4 s laddning + 0,9 s analys |
| | dependency-cruiser 18.9 | 35 | – | 2,6 s (25 s utan `--do-not-follow node_modules`) |
| | oxc-parser 0.160 + oxc-resolver 11 | 26 | 50 | 0,06 s |
| FC Vaxjo Mobile App `UI` (Expo, ~180 filer) | ts-morph | 181 | 634 | 6,1 s + 2,0 s |
| | dependency-cruiser | – | – | 4,2 s |
| | oxc | 177 | 627 | 0,25 s |

Exempel på etiketter som ts-morph gav direkt i FC Vaxjo Website:
- `layout.tsx ← @/lib/site :: site: { name: string; url: string; founded: string; ... }`
- planet `MatchList` i `MatchList.tsx`: `params: { matches: ClubMatch[]; emptyMessage?: string } -> React...`

Lärdomar från körningen:
- En komponent som importeras visar typen `typeof SiteFooter`. För en läsbar etikett tar man i stället den första parameterns typ (props) från `getCallSignatures()`.
- `getTypeText` utan omgivande nod skriver ut långa `import("C:/...").User`. Skicka med en nod och lämpliga `TypeFormatFlags` för korta namn.
- dependency-cruiser utan `--do-not-follow node_modules` gick igenom 1 923 moduler.

## Risker

- **TypeScript 7.** TS 7.0 (juli 2026) är skriven i Go och "does not ship with an API". 7.1 väntas komma med "a new (and different) API". För verktyg som behöver det gamla API:t finns `@typescript/typescript6`, som "re-exports the TypeScript 6.0 API" ([Announcing TypeScript 7.0](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/)). ts-morph 28 har egen TypeScript 6.0.2 inbakad (`@ts-morph/common`), så det fungerar oavsett vilken TypeScript-version det lästa projektet använder. Det är ett skäl till att välja ts-morph framför att själv bero på paketet `typescript`. ts-morph publicerades senast i april 2026. Hur det går vidare efter TS 7.1 är okänt.
- **Lägg läsningen bakom en egen modul.** Den ska ta in en projektmapp och ge ut galaxdata (stjärnor, kopplingar med etiketter, planeter). Då kan läsaren bytas, till exempel mot oxc plus TS 7.1:s API, utan att galaxen påverkas.
- **Projekt utan tsconfig** (rena JS-projekt). ts-morph kan skapa ett `Project` utan tsconfig och lägga till filer med glob. Det provades inte här.

## Källor

- TypeScript wiki, Using the Compiler API: https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API
- Announcing TypeScript 7.0 (Microsoft devblog): https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/
- ts-morph setup: https://ts-morph.com/setup/
- dependency-cruiser README och options-reference: https://github.com/sverweij/dependency-cruiser, https://github.com/sverweij/dependency-cruiser/blob/main/doc/options-reference.md
- madge README: https://github.com/pahen/madge
- Oxc parser-guide: https://oxc.rs/docs/guide/usage/parser.html
- Next.js Project structure: https://nextjs.org/docs/app/getting-started/project-structure
- Egna mätningar: ts-morph 28.0.0, dependency-cruiser 18.9.0, oxc-parser 0.160.0, oxc-resolver 11.24.2, Node 24.18, 2026-11-29.
