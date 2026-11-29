# Research: Which library should draw the galaxy?

Ticket: #3 (part of the map #1, blocks #4). Investigated 2026-11-29.

## Recommendation

**Choose Vasturiano's family: `3d-force-graph` (3D) and its twin `force-graph` (2D).** Use the vanilla variants, or `react-force-graph-2d`/`-3d` if the galaxy is built in React.

- **The choice does not lock in 2D or 3D.** The 2D and 3D variants have largely the same API (`graphData`, `onNodeClick`, `nodeAutoColorBy`, `linkLabel`, `d3Force`, `zoomToFit` …). The prototype ticket can therefore build both with the same data and the same code and compare them side by side. The React wrapper describes the four variants as having "identical interfaces". The parts that differ are custom drawing functions: canvas in 2D (`nodeCanvasObject`/`linkCanvasObject`), three.js objects in 3D (`nodeThreeObject`/`linkThreeObject`), plus the camera (`centerAt`/`zoom` in 2D, `cameraPosition` in 3D).
- **It has the most potential for a space feel.** The 3D variant gives depth, glow via three.js bloom in 4 lines, and particles that fly along the connections (a visible "data flow").
- **It needs the least code.** A clickable galaxy with a colour per folder fits in about 10 lines.
- **The size is enough.** The official "large graph" demo has 1238 nodes and 2602 links, i.e. in the same size class as the target (~1000 stars). There is no official figure for ~5000 connections. The prototype should measure FPS, especially with labels on all connections (see Risks).

**Alternative if the prototype shows that 2D wins and performance or labels become a problem:** `sigma.js` v4 (WebGL, 2D only). It has built-in connection labels (`renderEdgeLabels`) and is built for considerably larger graphs. On the other hand it has no 3D, no built-in force layout (it requires `graphology-layout-forceatlas2`) and needs more code to get a space feel. Choosing sigma is in practice choosing 2D.

**Not recommended: `cytoscape.js`.** The canvas renderer is built for diagrams and biological networks. The WebGL mode is still experimental and lacks some features. It has no 3D and weak space potential. Its strength, compound nodes (folders as boxes around stars), does fit "folders as constellations", but the look becomes more UML than galaxy.

## Comparison

| Criterion | 3d-force-graph / force-graph (+ react-force-graph) | sigma.js v4 | cytoscape.js 3.35 |
|---|---|---|---|
| Rendering | 3D: three.js/WebGL. 2D: HTML canvas | WebGL (GPU) | Canvas, experimental WebGL mode |
| 2D/3D | Both, same API → no lock-in | 2D only | 2D only |
| ~1000 stars / ~5000 connections | Official demo: 1238 / 2602. Reasonable, but should be measured | Plenty of margin. The performance guide talks about "hundreds of thousands of edges" | Weakest. Their own measurement: ~3200 nodes went from ~3 to ~10 FPS with WebGL |
| Click + zoom to star | `onNodeClick` + `cameraPosition(pos, lookAt, ms)` (3D) or `centerAt`/`zoom` (2D). Official example "click-to-focus" | `clickNode` event + `camera.animate()` or `fitViewportToNodes` (`@sigma/utils`) | `tap` event + `cy.animate({ center, zoom })` |
| Labels on connections | Hover text built in (`linkLabel`). Fixed text: 3D via `linkThreeObject` + `three-spritetext` (official example "text-links"), 2D via `linkCanvasObject` (official example, ~40 lines) | Built in: `renderEdgeLabels: true`, text from the connection's `label`, GPU-drawn SDF text | Built in: `label` in the style. In WebGL mode source and target labels are not supported |
| Group by folder | `nodeAutoColorBy('folder')`. Clustering with custom d3 forces via `d3Force(...)` | Colour via attribute. Official example "cluster-labels" | Best: compound nodes (`data.parent`) |
| Space feel (glow, depth) | Best: 3D depth, `orbit`/`fly` controls, bloom via `postProcessingComposer()`, `linkDirectionalParticles`, custom three.js objects per star | Medium: custom WebGL programs, "backdrop" styles. Flat | Weak |
| Code for a simple version | ~10 lines | ~15 lines plus layout package | ~15–20 lines plus layout extension |
| Maintenance (npm, Nov 2026) | 3d-force-graph 1.80.3, force-graph 1.52.1, react-force-graph-* 1.29.3, all updated 2026-11-27 | sigma 4.0.6 (2026-11-10), @react-sigma/core 6.0.0 | cytoscape 3.35.0 (2026-11-10) |

## Details per library

### 3d-force-graph / force-graph / react-force-graph

- The libraries come from the same author and are built on the same foundation (`kapsule`, `d3-force-3d`). `3d-force-graph` depends on `three` (>=0.179) and `three-forcegraph`. Source: npm metadata (`npm view 3d-force-graph dependencies`).
- `react-force-graph` provides four React components: `react-force-graph-2d` (canvas), `-3d` (three.js), `-vr` and `-ar`, with "identical interfaces". [README](https://github.com/vasturiano/react-force-graph)
- The layout is built in: d3-force by default or `forceEngine('ngraph')`. `numDimensions()` can be set to 1, 2 or 3, and `dagMode()` gives a hierarchical layout. [README](https://github.com/vasturiano/3d-force-graph)
- Click and focus: the official example [click-to-focus](https://github.com/vasturiano/3d-force-graph/blob/master/example/click-to-focus/index.html) moves the camera to the star with `Graph.cameraPosition(newPos, node, 3000)`.
- Glow: the official example [bloom-effect](https://github.com/vasturiano/3d-force-graph/blob/master/example/bloom-effect/index.html) adds `UnrealBloomPass` from three.js via `Graph.postProcessingComposer().addPass(bloomPass)`, with a black background `backgroundColor('#000003')`. The whole file is 26 lines.
- Text on connections in 3D: the official example [text-links](https://github.com/vasturiano/3d-force-graph/blob/master/example/text-links/index.html) uses `linkThreeObject` with a `SpriteText` and `linkPositionUpdate` to place the text in the middle of the connection.
- Text on connections in 2D: the official example [force-graph text-links](https://github.com/vasturiano/force-graph/blob/master/example/text-links/index.html) draws the text itself with `linkCanvasObject` and rotates it along the connection.
- Size: the example [large-graph](https://github.com/vasturiano/3d-force-graph/blob/master/example/large-graph/index.html) loads `datasets/blocks.json`. I counted 1238 nodes and 2602 links in the file. The README calls it "Larger graph (~4k elements)".
- Performance knobs according to the README: `warmupTicks`/`cooldownTicks`/`cooldownTime` (freeze the layout early), `pauseAnimation`, lower `nodeResolution`/`linkResolution`, and in 2D `autoPauseRedraw` (default `true`).

Minimal version (3D, vanilla):

```js
import ForceGraph3D from '3d-force-graph';

const galaxy = new ForceGraph3D(document.getElementById('galaxy'))
  .backgroundColor('#000003')
  .graphData({ nodes: stars, links: connections }) // { id, folder } / { source, target, name }
  .nodeAutoColorBy('folder')
  .nodeLabel('id')
  .linkLabel('name') // shown on hover
  .linkDirectionalParticles(1)
  .onNodeClick(star => showPlanets(star));
```

Swap `ForceGraph3D` for `ForceGraph` from `force-graph` to get the 2D version of the same code.

### sigma.js v4

- WebGL, built on `graphology`. "Render large graphs in the browser. Fast." [sigmajs.org](https://www.sigmajs.org/)
- Positions are only `x`/`y`, i.e. 2D. [Quickstart](https://sigmajs.org/get-started/quickstart/)
- Connection labels: "Edge labels are disabled by default. Enable them with the `renderEdgeLabels` setting." The text comes from the connection's `label`, and you can choose `labelPosition`, `labelBackgroundColor` and more. [Labels](https://sigmajs.org/how-to/labels/styles-positioning/)
- Events: `clickNode`, `enterNode`, `clickEdge` and others. Events on connections require `enableEdgeEvents: true`. [Events](https://sigmajs.org/reference/events/)
- Camera: `camera.animate({ x, y, ratio }, { duration })` and `fitViewportToNodes(renderer, [id], { animate: true })` from `@sigma/utils`. [Camera](https://sigmajs.org/how-to/interactivity/camera-viewport/)
- Performance: `antialiasEdges: false` gives "up to x5" on GPU time. The guide is about graphs with "hundreds of thousands of edges". [Performance](https://sigmajs.org/how-to/technical/performance/)
- The layout is not built in. You need, for example, `graphology-layout-forceatlas2`. The examples page includes `fa2-gpu-layout`, `cluster-labels` and `edge-label-styles`, among others. [Examples](https://sigmajs.org/examples/)
- React: `@react-sigma/core` 6.0.0 has peer dependencies `sigma ^4.0.0`, `react ^18 || ^19` (npm).

### cytoscape.js

- Canvas renderer. The WebGL mode arrived in 3.31 as "initial, experimental". In their own measurement a network with ~3200 nodes went from ~3 to ~10 FPS. Among other things, the mode lacks support for source and target labels on connections. [WebGL preview](https://blog.js.cytoscape.org/2025/01/13/webgl-preview/), [3.31.0](https://blog.js.cytoscape.org/2025/01/13/3.31.0-release/)
- Groups with compound nodes: `data: { parent: 'folder' }`. Layouts such as fCoSE and CoSE are available as extensions. [Docs](https://js.cytoscape.org/)

## Risks to test in the prototype (#4)

1. **Labels on all ~5000 connections at once.** In 3D each label becomes its own three.js object (`SpriteText`), and in 2D each label is redrawn every frame. None of the sources states the performance for that. Most things point to showing labels only on hover (`linkLabel`) or for the selected star's connections. That also fits the map's question about "touching many connections".
2. **Readability in 3D.** Text and clicks on small stars are harder in 3D. That is the real question for the 2D-vs-3D ticket, not the library.
3. **Grouping by folder** requires custom forces (`d3Force('x', ...)` and similar) if stars in the same folder should be pulled together into constellations. Colour per folder comes for free.

## Sources

- 3d-force-graph README and examples: https://github.com/vasturiano/3d-force-graph
- force-graph examples: https://github.com/vasturiano/force-graph
- react-force-graph README: https://github.com/vasturiano/react-force-graph
- sigma.js docs: https://www.sigmajs.org/ (quickstart, labels, events, camera, performance, examples)
- Cytoscape.js docs and blog: https://js.cytoscape.org/, https://blog.js.cytoscape.org/2025/01/13/webgl-preview/
- Versions and dependencies: `npm view <package>` (2026-11-29)
