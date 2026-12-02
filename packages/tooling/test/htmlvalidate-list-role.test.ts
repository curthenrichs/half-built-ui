import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { HtmlValidate, type ConfigData } from "html-validate";

/* A list without markers needs role="list" for Safari with VoiceOver,
   so the preset must not call that role redundant. The rule stays on
   for every other element. */

const hv = new HtmlValidate(
  JSON.parse(
    readFileSync(new URL("../src/htmlvalidate.json", import.meta.url), "utf-8"),
  ) as ConfigData,
);

async function ruleIds(html: string): Promise<string[]> {
  const report = await hv.validateString(html);

  return report.results.flatMap((r) => r.messages.map((m) => m.ruleId));
}

describe("html-validate list role", () => {
  it("allows role list on a list", async () => {
    expect(await ruleIds('<ul role="list"><li>One</li></ul>')).toEqual([]);

    expect(await ruleIds('<ol role="list"><li>One</li></ol>')).not.toContain(
      "no-redundant-role",
    );
  });

  it("still knows what a list may contain", async () => {
    expect(await ruleIds("<ul><p>One</p></ul>")).toContain(
      "element-permitted-content",
    );
  });

  it("still flags other redundant roles", async () => {
    expect(await ruleIds('<nav role="navigation">x</nav>')).toContain(
      "no-redundant-role",
    );
  });
});
