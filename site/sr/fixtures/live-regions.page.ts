/* The browser half of the live-region fixture: what each variant
   (variants.ts) does on Save. The server serves this transpiled, and
   the page's import map points the announce() import at the package's
   own dom.ts, so A runs the shipped code, never a copy of it.

   Every save also counts itself into the form's data-saves, so the
   spec can tell a save that never happened from one that happened and
   went unspoken. */
import { announce } from "@half-built/astro/scripts/core/dom.ts";

const form = document.querySelector<HTMLFormElement>("form[data-variant]");
const region = document.querySelector<HTMLElement>("[data-saved]");

if (form && region) {
  const variant = form.dataset.variant ?? "";
  const line = form.dataset.savedLine ?? "";
  let saves = 0;

  const write = (): void => {
    switch (variant) {
      case "B":
        region.textContent = "";

        setTimeout(() => {
          region.textContent = line;
        }, 150);

        break;

      case "D":
        setTimeout(() => {
          announce(region, line);
        }, 500);

        break;

      case "E":
        announce(region, `${line} Save ${String(saves)}.`);
        break;

      case "F": {
        /* ConsentBanner's choose(): the verb goes in, the ask panel
           hides, and the status panel shows and takes focus. */
        const verb = region.querySelector<HTMLElement>("[data-verb]");

        if (verb) verb.textContent = line;
        form.hidden = true;
        region.hidden = false;
        region.focus({ preventScroll: true });
        break;
      }

      case "G": {
        const p = document.createElement("p");

        p.textContent = line;
        region.replaceChildren(p);
        break;
      }

      default:
        /* A and C: the markup differs (status or alert), the write is
           the shipped one. */
        announce(region, line);
    }
  };

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    saves += 1;
    form.dataset.saves = String(saves);
    write();
  });

  form.dataset.ready = "true";
}
