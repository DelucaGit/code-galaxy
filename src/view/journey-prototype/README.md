# PROTOTYPE: journey layout (throwaway)

Question: how should a journey's stars line up, and what colour should a branch get? (spec #35)

Three layouts of one hand-written journey (`readGalaxy` in Code Galaxy itself), switchable with the yellow bar or `[` `]`, kept in `?variant=`:

- **A · Staircase**: first visit across, call depth down, straight lines.
- **B · Arcs**: stars on a gentle curve, each step an arc (calls above, returns below).
- **C · Staircase + arcs**: both.

Press `C` to cycle the branch colour options. The arrow keys step through the journey, so the layout switcher uses `[` and `]` instead.

Run: `npm run prototype:journey`, then open the printed file.

This lives on the `prototype/journey-layout` branch only; it never goes to main.
