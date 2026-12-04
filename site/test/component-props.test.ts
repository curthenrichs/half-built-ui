/* Every prop a package component declares is set on some page that gets
   built: the demo, another component, or the fixture page here, which
   holds the props the demo has no reason to show. A prop nothing sets
   could break with every suite green. */
import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { COMPONENTS, declared, FIXTURE, usage } from "./component-usage";

const DEMO = join(import.meta.dirname, "../src");

describe("component props", () => {
  it("every declared prop, and every listed value, is set somewhere", async () => {
    const used = await usage([DEMO, COMPONENTS, join(FIXTURE, "src")]);
    const missing: string[] = [];

    for (const [component, props] of declared()) {
      for (const { name, values } of props) {
        const given = used.get(component)?.get(name);

        if (given === undefined) {
          missing.push(`${component} ${name}`);
          continue;
        }

        for (const value of values) {
          if (!given.some((g) => g === value || g.includes(`"${value}"`))) {
            missing.push(`${component} ${name}="${value}"`);
          }
        }
      }
    }

    expect(missing).toEqual([]);
  });
});
