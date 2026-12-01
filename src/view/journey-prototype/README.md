# PROTOTYPE: journey layout (throwaway)

Question: how should a journey's stars line up, and what colour should a branch get? (spec #35)

Round 1 compared three layouts; layout B (arcs: stars on a gentle curve, calls above, returns below) won. Round 2 asks how to make the flow readable on top of it. Five variants of one hand-written journey (`readGalaxy` in Code Galaxy itself), switchable with the yellow bar or `[` `]`, kept in `?variant=`:

- **A · Road travelled**: arcs appear one by one as you step; steps already taken stay faint, the next step is hinted, later steps are hidden.
- **B · No return arcs**: a return has no arc of its own; the pulse travels back along its call's arc.
- **C · Step list**: every step as numbered text under the behaviours, returns indented and grey; the current step is highlighted and clicking a step jumps to it.
- **D · Numbered arcs**: each arc shows its step number at its middle.
- **E · No return arcs + step list**: B and C together.

Press `C` to cycle the branch colour options. The arrow keys step through the journey, so the layout switcher uses `[` and `]` instead.

Run: `npm run prototype:journey`, then open the printed file.

This lives on the `prototype/journey-layout` branch only; it never goes to main.
