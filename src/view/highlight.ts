import "./prism-manual.js";
import Prism from "prismjs";
import "prismjs/components/prism-typescript.js";
import "prismjs/components/prism-jsx.js";
import "prismjs/components/prism-tsx.js";

/** A run of text on one line, with Prism's token classes (e.g. ["token", "keyword"]), empty for plain text. */
export type CodePiece = { text: string; classes: string[] };

/** The Prism grammar for a file, by its extension; undefined for files shown as plain text. */
function grammarOf(path: string): Prism.Grammar | undefined {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  const language = (
    {
      js: "javascript",
      mjs: "javascript",
      cjs: "javascript",
      jsx: "jsx",
      ts: "typescript",
      mts: "typescript",
      cts: "typescript",
      tsx: "tsx",
    } as Record<string, string>
  )[extension];
  return language ? Prism.languages[language] : undefined;
}

/**
 * Splits a file into lines of highlighted pieces. Tokens that span lines (block comments, template strings)
 * are split at the line breaks, so every line can be shown (and later highlighted) on its own.
 * Only text comes out: the caller writes it with textContent, so code is never interpreted as HTML.
 */
export function highlightedLines(text: string, path: string): CodePiece[][] {
  const source = text.replace(/\r\n?/g, "\n");
  const grammar = grammarOf(path);
  const lines: CodePiece[][] = [[]];
  const add = (piece: string, classes: string[]) => {
    piece.split("\n").forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part) lines[lines.length - 1]!.push({ text: part, classes });
    });
  };
  const walk = (stream: Prism.TokenStream, classes: string[]) => {
    if (typeof stream === "string") {
      add(stream, classes);
    } else if (Array.isArray(stream)) {
      for (const part of stream) walk(part, classes);
    } else {
      const aliases = stream.alias ? ([] as string[]).concat(stream.alias) : [];
      // A nested token takes its own classes, like a nested span would; plain text inside takes the token's.
      walk(stream.content, ["token", stream.type, ...aliases]);
    }
  };
  walk(grammar ? Prism.tokenize(source, grammar) : source, []);
  return lines;
}
