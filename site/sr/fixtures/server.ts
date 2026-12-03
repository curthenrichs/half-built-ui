/* Serves the live-region fixture for the VoiceOver diagnostic, on
   localhost only: `node sr/fixtures/server.ts` from site/ (Node 22.18
   or later runs it with type stripping). The diagnostic's config starts
   it beside the site preview. A person can run it too and open
   http://127.0.0.1:4401/live-regions/ in real Safari for a hands-on
   VoiceOver pass: the index links every variant.

   Kept out of the site build on purpose: these pages are test
   apparatus, not demo, so they never reach ui.half-built-robots.com.

     /live-regions/          the index
     /live-regions/?v=A      one variant (variants.ts)
     /live-regions/page.js   live-regions.page.ts, transpiled
     /live-regions/dom.js    the package's own dom.ts, transpiled */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { FIXTURE_PORT, VARIANTS, type Variant } from "./variants.ts";

const PAGE_TS = fileURLToPath(new URL("live-regions.page.ts", import.meta.url));

const DOM_TS = fileURLToPath(
  import.meta.resolve("@half-built/astro/scripts/core/dom.ts"),
);

async function transpile(path: string): Promise<string> {
  const source = await readFile(path, "utf-8");

  return ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
}

const escape = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/* The region each variant writes to. A, B, D, E and G use
   ConsentSettings' status line; C swaps the role; F is ConsentBanner's
   done panel, hidden until the save and focusable from script. */
function region(v: Variant): string {
  if (v.id === "C") return `<p role="alert" data-saved></p>`;

  if (v.id === "F") {
    return `<div role="status" tabindex="-1" hidden data-saved>
      <p><span data-verb></span> You can change this on the <a href="/live-regions/">cookies page</a>.</p>
    </div>`;
  }

  return `<p role="status" data-saved></p>`;
}

function shell(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<script type="importmap">{"imports":{"@half-built/astro/scripts/core/dom.ts":"/live-regions/dom.js"}}</script>
<script type="module" src="/live-regions/page.js"></script>
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;
}

function variantPage(v: Variant): string {
  return shell(
    `Variant ${v.id}`,
    `<h1>Variant ${v.id}: ${escape(v.name)}</h1>
<form data-variant="${v.id}" data-saved-line="${escape(v.line)}">
  <button type="submit">Save cookie settings</button>
  ${v.id === "F" ? "" : region(v)}
</form>
${v.id === "F" ? region(v) : ""}`,
  );
}

function indexPage(): string {
  const items = VARIANTS.map(
    (v) =>
      `<li><a href="/live-regions/?v=${v.id}">Variant ${v.id}: ${escape(v.name)}</a></li>`,
  ).join("\n");

  return shell(
    "Live-region variants",
    `<h1>Live-region variants</h1>\n<ul>\n${items}\n</ul>`,
  );
}

const server = createServer((req, res) => {
  const url = new URL(
    req.url ?? "/",
    `http://localhost:${String(FIXTURE_PORT)}`,
  );

  const send = (status: number, type: string, body: string): void => {
    res.writeHead(status, {
      "content-type": `${type}; charset=utf-8`,
      "cache-control": "no-store",
    });

    res.end(body);
  };

  const script = (path: string): void => {
    transpile(path).then(
      (js) => {
        send(200, "text/javascript", js);
      },
      (err: unknown) => {
        send(500, "text/plain", String(err));
      },
    );
  };

  if (url.pathname === "/live-regions/page.js") {
    script(PAGE_TS);
    return;
  }

  if (url.pathname === "/live-regions/dom.js") {
    script(DOM_TS);
    return;
  }

  if (url.pathname === "/live-regions/") {
    const id = url.searchParams.get("v");

    if (!id) {
      send(200, "text/html", indexPage());
      return;
    }

    const v = VARIANTS.find((x) => x.id === id);

    if (v) {
      send(200, "text/html", variantPage(v));
      return;
    }
  }

  send(404, "text/plain", "not found");
});

server.listen(FIXTURE_PORT, "127.0.0.1", () => {
  console.log(
    `live-region fixture: http://127.0.0.1:${String(FIXTURE_PORT)}/live-regions/`,
  );
});
