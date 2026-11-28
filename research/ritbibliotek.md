# Research: Vilket bibliotek ska rita galaxen?

Ticket: #3 (del av kartan #1, blockerar #4). Undersökt 2026-11-29.

## Rekommendation

**Välj Vasturianos familj: `3d-force-graph` (3D) och dess tvilling `force-graph` (2D).** Använd vanilla-varianterna, eller `react-force-graph-2d`/`-3d` om galaxen byggs i React.

- **Valet låser inte 2D eller 3D.** 2D- och 3D-varianten har i stort sett samma API (`graphData`, `onNodeClick`, `nodeAutoColorBy`, `linkLabel`, `d3Force`, `zoomToFit` …). Prototypticketen kan därför bygga båda med samma data och samma kod och jämföra dem sida vid sida. React-wrappern beskriver de fyra varianterna som att de har "identical interfaces". De delar som skiljer sig är egna ritfunktioner: canvas i 2D (`nodeCanvasObject`/`linkCanvasObject`), three.js-objekt i 3D (`nodeThreeObject`/`linkThreeObject`), samt kameran (`centerAt`/`zoom` i 2D, `cameraPosition` i 3D).
- **Den har störst potential för rymdkänsla.** 3D-varianten ger djup, glöd via three.js bloom på 4 rader och partiklar som flyger längs kopplingarna (ett "dataflöde" man ser).
- **Det behövs minst kod.** En klickbar galax med färg per mapp ryms i omkring 10 rader.
- **Storleken räcker.** Den officiella "large graph"-demon har 1238 noder och 2602 länkar, alltså i samma storleksklass som målet (~1000 stjärnor). Det finns ingen officiell siffra för ~5000 kopplingar. Prototypen bör mäta FPS, särskilt med etiketter på alla kopplingar (se Risker).

**Alternativ om prototypen visar att 2D vinner och prestanda eller etiketter blir ett problem:** `sigma.js` v4 (WebGL, bara 2D). Den har inbyggda kopplingsetiketter (`renderEdgeLabels`) och är byggd för betydligt större grafer. Däremot har den ingen 3D, ingen inbyggd kraftlayout (den kräver `graphology-layout-forceatlas2`) och mer kod för att få en rymdkänsla. Att välja sigma är i praktiken att välja 2D.

**Avråds: `cytoscape.js`.** Canvas-renderaren är byggd för diagram och biologiska nätverk. WebGL-läget är fortfarande experimentellt och saknar en del funktioner. Den saknar 3D och har svag rymdpotential. Dess styrka, compound nodes (mappar som rutor runt stjärnor), passar visserligen "mappar som stjärnbilder", men utseendet blir mer UML än galax.

## Jämförelse

| Kriterium | 3d-force-graph / force-graph (+ react-force-graph) | sigma.js v4 | cytoscape.js 3.35 |
|---|---|---|---|
| Rendering | 3D: three.js/WebGL. 2D: HTML-canvas | WebGL (GPU) | Canvas, experimentellt WebGL-läge |
| 2D/3D | Båda, samma API → låser inte | Bara 2D | Bara 2D |
| ~1000 stjärnor / ~5000 kopplingar | Officiell demo: 1238 / 2602. Rimligt, men bör mätas | Gott om marginal. Prestandaguiden talar om "hundreds of thousands of edges" | Svagast. Egen mätning: ~3200 noder gick från ~3 till ~10 FPS med WebGL |
| Klick + zoom till stjärna | `onNodeClick` + `cameraPosition(pos, lookAt, ms)` (3D) eller `centerAt`/`zoom` (2D). Officiellt exempel "click-to-focus" | `clickNode`-händelse + `camera.animate()` eller `fitViewportToNodes` (`@sigma/utils`) | `tap`-händelse + `cy.animate({ center, zoom })` |
| Etiketter på kopplingar | Hovertext inbyggd (`linkLabel`). Fast text: 3D via `linkThreeObject` + `three-spritetext` (officiellt exempel "text-links"), 2D via `linkCanvasObject` (officiellt exempel, ~40 rader) | Inbyggt: `renderEdgeLabels: true`, text från kopplingens `label`, GPU-ritad SDF-text | Inbyggt: `label` i stil. I WebGL-läget stöds inte source- och target-etiketter |
| Gruppera per mapp | `nodeAutoColorBy('mapp')`. Klustring med egna d3-krafter via `d3Force(...)` | Färg via attribut. Officiellt exempel "cluster-labels" | Bäst: compound nodes (`data.parent`) |
| Rymdkänsla (glöd, djup) | Bäst: 3D-djup, kontroller `orbit`/`fly`, bloom via `postProcessingComposer()`, `linkDirectionalParticles`, egna three.js-objekt per stjärna | Medel: egna WebGL-program, "backdrop"-stilar. Plant | Svag |
| Kod för enkel version | ~10 rader | ~15 rader plus layout-paket | ~15–20 rader plus layout-extension |
| Underhåll (npm, nov 2026) | 3d-force-graph 1.80.3, force-graph 1.52.1, react-force-graph-* 1.29.3, alla uppdaterade 2026-11-27 | sigma 4.0.6 (2026-11-10), @react-sigma/core 6.0.0 | cytoscape 3.35.0 (2026-11-10) |

## Detaljer per bibliotek

### 3d-force-graph / force-graph / react-force-graph

- Biblioteken kommer från samma författare och är byggda på samma grund (`kapsule`, `d3-force-3d`). `3d-force-graph` beror på `three` (>=0.179) och `three-forcegraph`. Källa: npm-metadata (`npm view 3d-force-graph dependencies`).
- `react-force-graph` ger fyra React-komponenter: `react-force-graph-2d` (canvas), `-3d` (three.js), `-vr` och `-ar`, med "identical interfaces". [README](https://github.com/vasturiano/react-force-graph)
- Layouten är inbyggd: d3-force som standard eller `forceEngine('ngraph')`. `numDimensions()` kan sättas till 1, 2 eller 3, och `dagMode()` ger hierarkisk layout. [README](https://github.com/vasturiano/3d-force-graph)
- Klick och fokus: officiella exemplet [click-to-focus](https://github.com/vasturiano/3d-force-graph/blob/master/example/click-to-focus/index.html) flyttar kameran till stjärnan med `Graph.cameraPosition(newPos, node, 3000)`.
- Glöd: officiella exemplet [bloom-effect](https://github.com/vasturiano/3d-force-graph/blob/master/example/bloom-effect/index.html) lägger till `UnrealBloomPass` från three.js via `Graph.postProcessingComposer().addPass(bloomPass)`, med svart bakgrund `backgroundColor('#000003')`. Hela filen är 26 rader.
- Text på kopplingar i 3D: officiella exemplet [text-links](https://github.com/vasturiano/3d-force-graph/blob/master/example/text-links/index.html) använder `linkThreeObject` med en `SpriteText` och `linkPositionUpdate` för att placera texten mitt på kopplingen.
- Text på kopplingar i 2D: officiella exemplet [force-graph text-links](https://github.com/vasturiano/force-graph/blob/master/example/text-links/index.html) ritar texten själv med `linkCanvasObject` och roterar den efter kopplingen.
- Storlek: exemplet [large-graph](https://github.com/vasturiano/3d-force-graph/blob/master/example/large-graph/index.html) laddar `datasets/blocks.json`. Jag räknade filen till 1238 noder och 2602 länkar. README kallar det "Larger graph (~4k elements)".
- Prestandaknappar enligt README: `warmupTicks`/`cooldownTicks`/`cooldownTime` (frys layouten tidigt), `pauseAnimation`, lägre `nodeResolution`/`linkResolution`, och i 2D `autoPauseRedraw` (standard `true`).

Minsta version (3D, vanilla):

```js
import ForceGraph3D from '3d-force-graph';

const galax = new ForceGraph3D(document.getElementById('galax'))
  .backgroundColor('#000003')
  .graphData({ nodes: stjarnor, links: kopplingar }) // { id, mapp } / { source, target, namn }
  .nodeAutoColorBy('mapp')
  .nodeLabel('id')
  .linkLabel('namn') // visas vid hover
  .linkDirectionalParticles(1)
  .onNodeClick(stjarna => visaPlaneter(stjarna));
```

Byt `ForceGraph3D` mot `ForceGraph` från `force-graph` för att få 2D-versionen av samma kod.

### sigma.js v4

- WebGL, byggd på `graphology`. "Render large graphs in the browser. Fast." [sigmajs.org](https://www.sigmajs.org/)
- Positionerna är bara `x`/`y`, alltså 2D. [Quickstart](https://sigmajs.org/get-started/quickstart/)
- Kopplingsetiketter: "Edge labels are disabled by default. Enable them with the `renderEdgeLabels` setting." Texten kommer från kopplingens `label`, och man kan välja `labelPosition`, `labelBackgroundColor` med mera. [Labels](https://sigmajs.org/how-to/labels/styles-positioning/)
- Händelser: `clickNode`, `enterNode`, `clickEdge` med flera. Händelser på kopplingar kräver `enableEdgeEvents: true`. [Events](https://sigmajs.org/reference/events/)
- Kamera: `camera.animate({ x, y, ratio }, { duration })` och `fitViewportToNodes(renderer, [id], { animate: true })` från `@sigma/utils`. [Camera](https://sigmajs.org/how-to/interactivity/camera-viewport/)
- Prestanda: `antialiasEdges: false` ger "up to x5" på GPU-tid. Guiden handlar om grafer med "hundreds of thousands of edges". [Performance](https://sigmajs.org/how-to/technical/performance/)
- Layouten är inte inbyggd. Man behöver till exempel `graphology-layout-forceatlas2`. Exempelsidan har bland annat `fa2-gpu-layout`, `cluster-labels` och `edge-label-styles`. [Examples](https://sigmajs.org/examples/)
- React: `@react-sigma/core` 6.0.0 har peer-beroende `sigma ^4.0.0`, `react ^18 || ^19` (npm).

### cytoscape.js

- Canvas-renderare. WebGL-läget kom i 3.31 som "initial, experimental". I deras egen mätning gick ett nätverk med ~3200 noder från ~3 till ~10 FPS. Läget saknar bland annat stöd för source- och target-etiketter på kopplingar. [WebGL preview](https://blog.js.cytoscape.org/2025/01/13/webgl-preview/), [3.31.0](https://blog.js.cytoscape.org/2025/01/13/3.31.0-release/)
- Grupper med compound nodes: `data: { parent: 'mapp' }`. Layouter som fCoSE och CoSE finns som extensions. [Docs](https://js.cytoscape.org/)

## Risker att testa i prototypen (#4)

1. **Etiketter på alla ~5000 kopplingar samtidigt.** I 3D blir varje etikett ett eget three.js-objekt (`SpriteText`), och i 2D ritas varje etikett om varje bildruta. Ingen av källorna anger prestanda för det. Det mesta talar för att visa etiketter bara vid hover (`linkLabel`) eller för den valda stjärnans kopplingar. Det passar också kartans fråga om "röra vid många kopplingar".
2. **Läsbarhet i 3D.** Text och klick på små stjärnor är svårare i 3D. Det är den egentliga frågan för 2D-mot-3D-ticketen, inte biblioteket.
3. **Gruppering per mapp** kräver egna krafter (`d3Force('x', ...)` och liknande) om stjärnor i samma mapp ska dras ihop till stjärnbilder. Färg per mapp är gratis.

## Källor

- 3d-force-graph README och exempel: https://github.com/vasturiano/3d-force-graph
- force-graph exempel: https://github.com/vasturiano/force-graph
- react-force-graph README: https://github.com/vasturiano/react-force-graph
- sigma.js docs: https://www.sigmajs.org/ (quickstart, labels, events, camera, performance, examples)
- Cytoscape.js docs och blogg: https://js.cytoscape.org/, https://blog.js.cytoscape.org/2025/01/13/webgl-preview/
- Versioner och beroenden: `npm view <paket>` (2026-11-29)
