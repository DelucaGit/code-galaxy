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

**Run order**: The order in which things happen while the app runs. Read from the code, not recorded from a run, so it is the likely order; a journey shows it.

**Behaviour**: Something the app does, picked from a list to see its journey. It is one function of the app's own code that the tests use, named after the function and described by the names of the tests that use it. When the codebase has no tests, the entry points are the behaviours.

**Journey**: The path a behaviour takes through the stars, in run order. Its stars leave the galaxy and line up so the order can be followed by eye; the rest of the galaxy fades. Where the code reader cannot follow a call (a function handed to a library, a function picked from data), the journey shows a clear stop instead of guessing.
_Avoid_: trace, path, flow

**Step**: One hop in a journey, from one star to another. The user steps forward and back through a journey; nothing moves on its own.

**Return**: A step back to the star that made a call, once the called function has finished. Calls arc above the line of stars, returns below. A call into a neighbour galaxy, or a stop where the trail is lost, has no return.

**Journey mode**: The galaxy while a journey is open. Clicking a star opens it instead of showing its solar system; Esc or the close button goes back to the galaxy.

**Line-up**: The journey's stars set out in a row, in the order the journey first visits them, so the steps can be followed by eye.

**Folded call**: A call that stays inside one star. It is not a step; it is kept inside that star's visit, in run order.

**Opened star**: A star clicked during a journey, showing the folded calls of its visit at the current step.

**Repeated step**: A step whose call sits inside a loop. It is shown once and marked "repeats".

**Branch**: A place where a journey splits (`if`, `switch`, `? :`). Its paths have their own colour and are marked with their condition.

**Entry point**: A star that the framework or runtime calls from the outside, e.g. a Next.js page or an API route, or the file named in `main`/`bin` in `package.json`. It is where the flow begins. Usually no other star has connections into it, but it can (a layout may import another layout); what makes it an entry point is that something outside the codebase calls it. Looks different from ordinary stars.
_Avoid_: root, start file

**Sun**: The main entry point: the entry point with the most connections. It is drawn as a real sun, larger than every other star, and with nothing selected the camera orbits around it. Not the same thing as the selected star of a solar system.

**Test star**: A star that is a test file. Shown by default but looks different from the app's own stars.

**Solar system**: The selected star together with its planets orbiting it. Shown when a star is clicked.

**Planet**: A star shown orbiting the selected star because it is directly connected to it: a file the selected star uses or a file that uses it. Planets and their lines are white; the pulses on a planet's line show the data's direction by colour and movement: gold flowing in from a file the selected star uses, blue flowing out to a file that uses it. A file connected both ways (an import cycle) is one planet with two lines, one with gold pulses and one with blue. Only the codebase's own files, never neighbour galaxies.

**Code view**: The selected star's source code, shown read-only beside the galaxy. During a journey it can follow the steps, showing the file each call is made from with the call's line lit up. It is where you see what is inside a file.
