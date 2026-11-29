# Colours

What each colour in the galaxy view means and where it is defined. The on-screen colour legend (`src/view/legend.ts`) reads the same constants, so it shows exactly what the view draws.

**Update this document whenever a colour or its meaning changes.** The values may still change with the colour theme (#17).

| Colour | Meaning | Defined in |
| --- | --- | --- |
| One hue per folder (`hsl(n × 137.5°, 75%, 70%)`) | Folder colour: stars in the same folder share a colour. It only groups files; it means nothing else. | `src/view/colours.ts`, `folderColour` (used by `folderColours` in `src/view/main.ts`) |
| Warm yellow `#ffd36b`, larger | Entry point | `src/view/star-kind-style.ts`, `STAR_KIND_STYLE["entry-point"]` |
| Grey-blue `#7f93b2`, smaller | Test star | `src/view/star-kind-style.ts`, `STAR_KIND_STYLE["test-star"]` |
| Violet `#a77bff`, faint, at the outskirts | Neighbour galaxy | `src/view/star-kind-style.ts`, `STAR_KIND_STYLE["neighbour-galaxy"]` |
| Gold `#ffcf7a` | Planet (and connection) for a file the selected star uses | `src/view/colours.ts`, `DIRECTION_COLOURS.uses` |
| Blue `#7ab8ff` | Planet (and connection) for a file that uses the selected star | `src/view/colours.ts`, `DIRECTION_COLOURS["used-by"]` |
| Half gold, half blue | Planet for a file connected both ways (an import cycle) | `DIRECTION_COLOURS` in `src/view/colours.ts`, drawn by `buildSolarSystem` in `src/view/solar-system.ts` |
| Gold / blue lit-up lines | Code view: gold for import lines, blue for used exports | CSS vars `--uses` / `--used-by`, set from `DIRECTION_COLOURS` by `setColourVariables` in `src/view/legend.ts`; styled in `src/view/index.html` |
| Prism token colours | Syntax highlighting in the code view only; no meaning beyond the code's grammar | `src/view/index.html`, the `.token` rules |
