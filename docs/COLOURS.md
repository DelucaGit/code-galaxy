# Colours

What each colour in the galaxy view means and where it is defined. The on-screen colour legend (`src/view/legend.ts`) reads the same constants, so it shows exactly what the view draws.

**Update this document whenever a colour or its meaning changes.** The values may still change with the colour theme (#17).

Every star shines white: a bright core, a soft glow and a few short light rays. A star's colour means nothing; kinds of star differ only in size and brightness, and colour is kept for direction (gold and blue) and for the paths of a branch in a journey. Planets and their lines are white too; only the pulses on a planet's line and the code view's lit-up lines carry a direction colour. The one star that is not white is the sun (the main entry point), drawn as a real sun: a warm, textured surface and a corona.

| Colour | Meaning | Defined in |
| --- | --- | --- |
| White `#ffffff`, with starlight (core, glow, rays) | Every star. It means nothing beyond "a file" | `src/view/colours.ts`, `STARLIGHT_COLOUR`; the look is drawn by `starlightMaker` in `src/view/starlight.ts` |
| Orange surface `#e8701c` with brighter granules `#ffd37a`, warm corona `#ffb04f` | The sun: the main entry point, the one with the most connections. Clearly larger than every other star | `src/view/colours.ts`, `SUN_COLOURS`; the look is drawn by `sunMaker` in `src/view/sun.ts`, its size (`SUN_SIZE_OVER_LARGEST_STAR`) set in `src/view/main.ts` |
| White, larger | Every other entry point | `src/view/star-kind-style.ts`, `STAR_KIND_STYLE["entry-point"].size` |
| White, smaller | Test star | `src/view/star-kind-style.ts`, `STAR_KIND_STYLE["test-star"].size` |
| White, faint, at the outskirts | Neighbour galaxy | `src/view/star-kind-style.ts`, `STAR_KIND_STYLE["neighbour-galaxy"].opacityWhenNothingSelected` |
| White `#ffffff` | Planet, its name tag and its line from the selected star. It means nothing beyond "a connected file" | `src/view/colours.ts`, `STARLIGHT_COLOUR`; drawn by `buildSolarSystem` in `src/view/solar-system.ts` |
| White `#ffffff`, at different strengths | Journey mode: an arc per step. The current step is bright and carries a white pulse with the function's name; steps already taken stay faint; the next step is only hinted; later steps are hidden. It means nothing beyond "a step" | `src/view/colours.ts`, `STARLIGHT_COLOUR`; strengths in `ARC_OPACITY` in `src/view/journey-arcs.ts`, the pulse drawn by `src/view/journey-pulse.ts` |
| Mint `#3ee6c4`, magenta `#ff5fd2`, lime `#a6ff5c` (provisional, still to be picked by looking) | Journey mode: a branch, where the journey splits (`if`, `switch`, `? :`). Each path's arcs take the next colour in turn, and the first arc of each path carries a label with its condition in the same colour. Clearly apart from white, gold and blue | `src/view/colours.ts`, `BRANCH_PATH_COLOURS`; applied in `src/view/journey-arcs.ts`, labels drawn by `src/view/journey-branch-labels.ts` |
| Gold `#ffcf7a` | Pulses on a planet's line, flowing in from a file the selected star uses | `src/view/colours.ts`, `DIRECTION_COLOURS.uses` |
| Blue `#7ab8ff` | Pulses on a planet's line, flowing out to a file that uses the selected star | `src/view/colours.ts`, `DIRECTION_COLOURS["used-by"]` |
| Gold and blue pulses | A planet connected both ways (an import cycle): two white lines, bent apart, one with gold pulses and one with blue | `DIRECTION_COLOURS` in `src/view/colours.ts`, drawn by `buildSolarSystem` in `src/view/solar-system.ts` |
| Gold / blue lit-up lines | Code view: gold for import lines, blue for used exports | CSS vars `--uses` / `--used-by`, set from `DIRECTION_COLOURS` by `setColourVariables` in `src/view/legend.ts`; styled in `src/view/index.html` |
| Prism token colours | Syntax highlighting in the code view only; no meaning beyond the code's grammar | `src/view/index.html`, the `.token` rules |
| Black `#000000` | Space: the background behind the galaxy and around the panels. It means nothing | `src/view/colours.ts`, `SPACE_COLOUR`; set on the graph in `src/view/main.ts` and as the CSS var `--bg` by `setColourVariables` in `src/view/legend.ts` (`src/view/index.html` has the same value until it runs) |
