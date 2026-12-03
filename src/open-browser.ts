import { spawn } from "node:child_process";

/** Opens a URL in the default browser, without extra dependencies. */
export function openBrowser(url: string): void {
  const [command, args] =
    process.platform === "win32"
      ? ["cmd", ["/c", "start", '""', url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  const child = spawn(command, args, { stdio: "ignore", detached: true, windowsVerbatimArguments: process.platform === "win32" });
  child.on("error", () => console.log(`Open ${url} in your browser.`));
  child.unref();
}
