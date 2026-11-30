import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, test } from "vitest";

/**
 * Mechanical house rules, checked by reading the source text.
 * Each failure names the file and line so the fix is obvious.
 */

const ROOT = join(import.meta.dirname, "..");
const VIEW_DIR = join(ROOT, "src", "view");
const SERVER_FILE = join(ROOT, "src", "server.ts");

/** URLs the view genuinely needs (e.g. an SVG xmlns). The view bundles everything locally, so this is empty today. */
const ALLOWED_VIEW_URLS: readonly string[] = [];

interface Line {
  file: string;
  number: number;
  text: string;
}

function linesOf(path: string): Line[] {
  const file = relative(ROOT, path).replaceAll("\\", "/");
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .map((text, index) => ({ file, number: index + 1, text }));
}

function viewFiles(): string[] {
  return readdirSync(VIEW_DIR, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ts") || name === "index.html")
    .map((name) => join(VIEW_DIR, name));
}

function describeViolations(rule: string, violations: Line[]): string {
  return [rule, ...violations.map((line) => `  ${line.file}:${line.number}: ${line.text.trim()}`)].join("\n");
}

describe("repo rules", () => {
  test("the view puts file text into the DOM only through textContent or DOM nodes", () => {
    const htmlSink = /\b(innerHTML|outerHTML|insertAdjacentHTML)\b|document\.write/;
    const violations = viewFiles()
      .flatMap(linesOf)
      .filter((line) => htmlSink.test(line.text));
    expect(
      violations,
      describeViolations("src/view must use textContent or DOM nodes, not an HTML string sink:", violations),
    ).toEqual([]);
  });

  test("the view loads nothing from the network; everything is bundled locally", () => {
    const url = /https?:\/\/[^\s"'`<>)]*/g;
    const violations = viewFiles()
      .flatMap(linesOf)
      .filter((line) => (line.text.match(url) ?? []).some((found) => !ALLOWED_VIEW_URLS.includes(found)));
    expect(
      violations,
      describeViolations("src/view must not contain http(s) URLs outside ALLOWED_VIEW_URLS:", violations),
    ).toEqual([]);
  });

  test("the server listens only on 127.0.0.1", () => {
    const lines = linesOf(SERVER_FILE);
    const listenCalls = lines.filter((line) => /\.listen\(/.test(line.text));
    const violations = listenCalls.filter((line) => !/\.listen\([^,]+,\s*"127\.0\.0\.1"/.test(line.text));
    expect(listenCalls.length, "src/server.ts should call listen at least once").toBeGreaterThan(0);
    expect(
      violations,
      describeViolations('src/server.ts must call listen(port, "127.0.0.1", ...) on one line:', violations),
    ).toEqual([]);
  });
});
