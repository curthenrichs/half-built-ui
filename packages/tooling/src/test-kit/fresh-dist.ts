/* A suite that reads a build tests whatever was built last. This fails
   it, naming the file, when a source changed after the build. */
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const SKIP = new Set(["node_modules", ".astro"]);

/* The newest modified time under path, and the file that has it. */
function newest(path: string): { file: string; time: number } {
  const stat = statSync(path);

  if (!stat.isDirectory()) return { file: path, time: stat.mtimeMs };

  let found = { file: path, time: 0 };

  for (const entry of readdirSync(path)) {
    if (SKIP.has(entry)) continue;
    const inside = newest(join(path, entry));
    if (inside.time > found.time) found = inside;
  }

  return found;
}

/** Throws unless the build in dist is newer than every source. */
export function assertFreshDist(dist: string, sources: string[]): void {
  if (!existsSync(dist)) throw new Error(`no build at ${dist}; build first`);
  const built = newest(dist).time;

  for (const source of sources) {
    const { file, time } = newest(source);

    if (time > built) {
      throw new Error(
        `${file} is newer than the build in ${dist}; build again`,
      );
    }
  }
}
