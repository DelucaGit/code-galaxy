# Colours

What each colour in the galaxy view means and where it is defined. The on-screen colour legend (`src/view/legend.ts`) reads the same constants, so it shows exactly what the view draws.

**Update this document whenever a colour or its meaning changes.** The values may still change with the colour theme (#17).

Every star shines white: a bright core, a soft glow and a few short light rays. A star's colour means nothing; kinds of star differ only in size and brightness, and colour is kept for direction (gold and blue). The one exception is the sun (the main entry point), drawn as a real sun: a warm, textured surface and a corona.

| Colour | Meaning | Defined in |
| --- | --- | --- |
| White `#ffffff`, with starlight (core, glow, rays) | Every star. It means nothing beyond "a file" | `src/view/colours.ts`, `STARLIGHT_COLOUR`; the look is drawn by `starlightMaker` in `src/view/starlight.ts` |
| Orange surface `#e8701c` with brighter granules `#ffd37a`, warm corona `#ffb04f` | The sun: the main entry point, the one with the most connections. Clearly larger than every other star | `src/view/colours.ts`, `SUN_COLOURS`; the look is drawn by `sunMaker` in `src/view/sun.ts`, its size (`SUN_SIZE_OVER_LARGEST_STAR`) set in `src/view/main.ts` |
| White, larger | Every other entry point | `src/view/star-kind-style.ts`, `STAR_KIND_STYLE["entry-point"].size` |
| White, smaller | Test star | `src/view/star-kind-style.ts`, `STAR_KIND_STYLE["test-star"].size` |
| White, faint, at the outskirts | Neighbour galaxy | `src/view/star-kind-style.ts`, `STAR_KIND_STYLE["neighbour-galaxy"].opacityWhenNothingSelected` |
| Gold `#ffcf7a` | Planet, its line and the pulses on it for a file the selected star uses | `src/view/colours.ts`, `DIRECTION_COLOURS.uses` |
| Blue `#7ab8ff` | Planet, its line and the pulses on it for a file that uses the selected star | `src/view/colours.ts`, `DIRECTION_COLOURS["used-by"]` |
| Half gold, half blue | Planet for a file connected both ways (an import cycle) | `DIRECTION_COLOURS` in `src/view/colours.ts`, drawn by `buildSolarSystem` in `src/view/solar-system.ts` |
| Gold / blue lit-up lines | Code view: gold for import lines, blue for used exports | CSS vars `--uses` / `--used-by`, set from `DIRECTION_COLOURS` by `setColourVariables` in `src/view/legend.ts`; styled in `src/view/index.html` |
| Prism token colours | Syntax highlighting in the code view only; no meaning beyond the code's grammar | `src/view/index.html`, the `.token` rules |
