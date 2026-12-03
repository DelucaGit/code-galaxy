/** Asks the user one question and resolves with their answer. */
export type Ask = (question: string) => Promise<string>;

/**
 * The subfolder question: the folder had no tsconfig.json, but these subfolders do.
 * Resolves with the chosen subfolder, or undefined when the user does not want to open one.
 */
export async function askForSubfolder(subfolders: string[], ask: Ask): Promise<string | undefined> {
  if (subfolders.length === 1) {
    const [only] = subfolders;
    const answer = await ask(`I found a TypeScript project in \`${only}/\`, do you want to open it? (Y/n) `);
    return /^\s*(y|yes)?\s*$/i.test(answer) ? only : undefined;
  }

  const list = subfolders.map((subfolder, index) => `  ${index + 1}) ${subfolder}/`).join("\n");
  let question = `I found TypeScript projects in several subfolders:\n${list}\nWhich one do you want to open? (1-${subfolders.length}, empty to cancel) `;
  for (;;) {
    const answer = (await ask(question)).trim();
    if (answer === "") return undefined;
    const chosen = subfolders[Number(answer) - 1];
    if (Number.isInteger(Number(answer)) && chosen !== undefined) return chosen;
    question = `Please answer with a number from 1 to ${subfolders.length}, or leave it empty to cancel. `;
  }
}
