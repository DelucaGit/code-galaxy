import { describe, expect, it } from "vitest";
import { askForSubfolder } from "../src/subfolder-question.js";

/** A fake user who gives these answers in order, and remembers the questions asked. */
function user(...answers: string[]) {
  const questions: string[] = [];
  const ask = async (question: string) => {
    questions.push(question);
    return answers.shift() ?? "";
  };
  return { ask, questions };
}

describe("subfolder question", () => {
  it("asks whether to open the one found TypeScript project", async () => {
    const { ask, questions } = user("y");

    expect(await askForSubfolder(["UI"], ask)).toBe("UI");
    expect(questions[0]).toContain("I found a TypeScript project in `UI/`, do you want to open it?");
  });

  it("opens nothing when the user says no", async () => {
    expect(await askForSubfolder(["UI"], user("n").ask)).toBeUndefined();
  });

  it("lets the user pick one of several candidates by number", async () => {
    const { ask, questions } = user("2");

    expect(await askForSubfolder(["server", "UI"], ask)).toBe("UI");
    expect(questions[0]).toContain("1) server/");
    expect(questions[0]).toContain("2) UI/");
  });

  it("asks again after an answer that is not a candidate", async () => {
    const { ask, questions } = user("7", "1");

    expect(await askForSubfolder(["server", "UI"], ask)).toBe("server");
    expect(questions).toHaveLength(2);
  });
});
