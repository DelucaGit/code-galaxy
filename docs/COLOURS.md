# Colours

What each colour in the galaxy view means and where it is defined. The on-screen colour legend (`src/view/legend.ts`) reads the same constants, so it shows exactly what the view draws.

**Update this document whenever a colour or its meaning changes.** The values may still change with the colour theme (#17).

Bright, strong colours are only for things with meaning. Folder colours are soft and muted, and `test/colours.test.ts` measures this in OKLab/OKLCH (`src/view/oklab.ts`): each folder colour is at least ΔE_OK 0.12 from every meaning colour, has lower chroma and lower lightness than every meaning colour, has lightness of at least 0.5 so it stays visible on the dark background, and is at least ΔE_OK 0.04 from every other folder colour. A new colour with meaning must keep these tests passing.

| Colour | Meaning | Defined in |
| --- | --- | --- |
| Muted palette: dusty rose `#815f5c`, sage `#747c5e`, mauve `#796781`, teal `#557a70`, clay `#8e7060`, slate teal `#4c6f7d`, olive `#636e51` | Folder colour: stars in the same folder share a colour. It only groups files; it means nothing else. Folders take the palette in sorted order, so neighbouring folders differ; it repeats when there are more folders. | `src/view/colours.ts`, `FOLDER_PALETTE` and `folderColour` (used by `folderColours` in `src/view/main.ts`) |
| Warm yellow `#ffd36b`, larger | Entry point | `src/view/star-kind-style.ts`, `STAR_KIND_STYLE["entry-point"]` |
| Grey-blue `#7f93b2`, smaller | Test star | `src/view/star-kind-style.ts`, `STAR_KIND_STYLE["test-star"]` |
| Violet `#a77bff`, faint, at the outskirts | Neighbour galaxy | `src/view/star-kind-style.ts`, `STAR_KIND_STYLE["neighbour-galaxy"]` |
| Gold `#ffcf7a` | Planet, its line and the pulses on it for a file the selected star uses | `src/view/colours.ts`, `DIRECTION_COLOURS.uses` |
| Blue `#7ab8ff` | Planet, its line and the pulses on it for a file that uses the selected star | `src/view/colours.ts`, `DIRECTION_COLOURS["used-by"]` |
| Half gold, half blue | Planet for a file connected both ways (an import cycle) | `DIRECTION_COLOURS` in `src/view/colours.ts`, drawn by `buildSolarSystem` in `src/view/solar-system.ts` |
| Gold / blue lit-up lines | Code view: gold for import lines, blue for used exports | CSS vars `--uses` / `--used-by`, set from `DIRECTION_COLOURS` by `setColourVariables` in `src/view/legend.ts`; styled in `src/view/index.html` |
| Prism token colours | Syntax highlighting in the code view only; no meaning beyond the code's grammar | `src/view/index.html`, the `.token` rules |
