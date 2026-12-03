// Must be imported before prismjs: tells Prism not to highlight the page by itself on load.
// The code view asks Prism for tokens and builds the DOM on its own (see highlight.ts).
(globalThis as unknown as { Prism?: { manual?: boolean } }).Prism = { manual: true };

export {};
