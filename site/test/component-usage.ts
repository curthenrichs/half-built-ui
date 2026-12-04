/* Which props each package component declares, and which ones any page
   sets. component-props.test.ts compares the two. */
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parse } from "@astrojs/compiler";
import type { Node } from "@astrojs/compiler/types";
import ts from "typescript";

const ROOT = join(import.meta.dirname, "../..");

export const COMPONENTS = join(ROOT, "packages/astro/src/components");
export const FIXTURE = join(ROOT, "site/test/fixtures/component-props");

/* The exports map's other name for a component file. */
const ALIAS: Partial<Record<string, string>> = { Masthead: "SiteHeader" };

export interface Declared {
  name: string;
  /* A prop's string literal values, when its type lists them here. */
  values: string[];
}

const astroFiles = (dir: string): string[] =>
  readdirSync(dir, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".astro"))
    .map((f) => join(dir, f));

const frontmatter = (source: string): string =>
  /^---\r?\n([\s\S]*?)\n---/.exec(source)?.[1] ?? "";

/* Every prop written out in the component's own Props, unions,
   intersections and file-local types included. Attributes it passes
   through (HTMLAttributes) and models imported from elsewhere are the
   consumer's data, not props declared here. */
function declaredProps(source: string): Declared[] {
  const file = ts.createSourceFile(
    "props.ts",
    frontmatter(source),
    ts.ScriptTarget.Latest,
    true,
  );

  const locals = new Map<string, ts.TypeNode | ts.InterfaceDeclaration>();

  file.forEachChild((node) => {
    if (ts.isInterfaceDeclaration(node)) locals.set(node.name.text, node);
    if (ts.isTypeAliasDeclaration(node)) locals.set(node.name.text, node.type);
  });

  const found = new Map<string, Declared>();

  const literals = (type: ts.TypeNode | undefined): string[] => {
    if (!type) return [];
    if (ts.isUnionTypeNode(type)) return type.types.flatMap(literals);

    if (ts.isLiteralTypeNode(type) && ts.isStringLiteral(type.literal)) {
      return [type.literal.text];
    }

    if (ts.isTypeReferenceNode(type)) {
      const local = locals.get(type.typeName.getText());

      return local && !ts.isInterfaceDeclaration(local) ? literals(local) : [];
    }

    return [];
  };

  const collect = (type: ts.TypeNode | ts.InterfaceDeclaration): void => {
    if (ts.isUnionTypeNode(type) || ts.isIntersectionTypeNode(type)) {
      type.types.forEach(collect);
    } else if (ts.isParenthesizedTypeNode(type)) {
      collect(type.type);
    } else if (ts.isTypeReferenceNode(type)) {
      const local = locals.get(type.typeName.getText());
      if (local) collect(local);
    } else if (ts.isInterfaceDeclaration(type) || ts.isTypeLiteralNode(type)) {
      for (const member of type.members) {
        if (!ts.isPropertySignature(member)) continue;
        if (member.type?.kind === ts.SyntaxKind.NeverKeyword) continue;
        const name = member.name.getText().replace(/["']/g, "");
        found.set(name, { name, values: literals(member.type) });
      }
    }
  };

  const props = locals.get("Props");
  if (props) collect(props);

  return [...found.values()];
}

export const declared = (): Map<string, Declared[]> =>
  new Map(
    astroFiles(COMPONENTS).map((f) => [
      basename(f, ".astro"),
      declaredProps(readFileSync(f, "utf-8")),
    ]),
  );

/* component -> prop -> every value it is given, as written. */
export type Usage = Map<string, Map<string, string[]>>;

export async function usage(dirs: string[]): Promise<Usage> {
  const used: Usage = new Map();

  for (const file of dirs.flatMap(astroFiles)) {
    const source = readFileSync(file, "utf-8");
    const names = new Map<string, string>();

    for (const m of source.matchAll(
      /import\s+(\w+)\s+from\s+"[^"]*?(\w+)\.astro"/g,
    )) {
      names.set(m[1], ALIAS[m[2]] ?? m[2]);
    }

    const visit = (node: Node): void => {
      if (node.type === "component") {
        const name = names.get(node.name);

        if (name !== undefined) {
          const props = used.get(name) ?? new Map<string, string[]>();
          used.set(name, props);

          for (const a of node.attributes) {
            props.set(a.name, [...(props.get(a.name) ?? []), a.value]);
          }
        }
      }

      if ("children" in node) node.children.forEach(visit);
    };

    visit((await parse(source)).ast);
  }

  return used;
}
