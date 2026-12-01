# Glossary

**Codebase**: A TypeScript/JavaScript project the user wants to understand. Not the same thing as a database.

**Galaxy**: The whole visual picture of a codebase.

**Neighbour galaxy**: An external package (e.g. `react`, `next`) that the codebase imports from. Shown as its own, fainter galaxy at the outskirts. Inside it, only what the codebase actually uses is shown, never the package's own files.
_Avoid_: external star, dependency node

**Hidden**: Something that exists in the codebase but is deliberately not shown in the galaxy, e.g. Node's built-in modules, generated folders, or things the user has chosen to ignore.

**Star**: A file (module) in the codebase. The smallest unit visible in the galaxy when looking at the whole.
_Avoid_: node, point

**Connection**: One star importing something from another star. Drawn as a line between them, with a label showing what is imported and its types.
_Avoid_: edge, link

**Data flow**: Which data travels across a connection, read from the types in the code. Not the same thing as run order.

**Run order**: The order in which things happen while the app runs. Not part of the first version.

**Entry point**: A star that the framework or runtime calls from the outside, e.g. a Next.js page or an API route, or the file named in `main`/`bin` in `package.json`. It is where the flow begins. Usually no other star has connections into it, but it can (a layout may import another layout); what makes it an entry point is that something outside the codebase calls it. Looks different from ordinary stars.
_Avoid_: root, start file

**Sun**: The main entry point: the entry point with the most connections. It is drawn as a real sun, larger than every other star, and with nothing selected the camera orbits around it. Not the same thing as the selected star of a solar system.

**Test star**: A star that is a test file. Shown by default but looks different from the app's own stars.

**Solar system**: The selected star together with its planets orbiting it. Shown when a star is clicked.

**Planet**: A star shown orbiting the selected star because it is directly connected to it: a file the selected star uses or a file that uses it. Planets and their lines are white; the pulses on a planet's line show the data's direction by colour and movement: gold flowing in from a file the selected star uses, blue flowing out to a file that uses it. A file connected both ways (an import cycle) is one planet with two lines, one with gold pulses and one with blue. Only the codebase's own files, never neighbour galaxies.

**Code view**: The selected star's source code, shown read-only beside the galaxy. It is where you see what is inside a file.
