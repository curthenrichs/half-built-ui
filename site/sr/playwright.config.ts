/* The screen-reader runs (the screen-readers job in ci.yml), on
   @half-built/tooling's screen-reader kit. Not part of `npm test` or
   `test:browser`, since it needs a real screen reader. Run it with `npm run
   test:sr -- --project nvda` (or `voiceover`) after the kit's
   runner-setup.mjs and a site build; on a desktop it takes over the
   real screen reader, so it is meant for the runner. */
import { defineScreenReaderConfig } from "@half-built/tooling/test-kit/screen-readers/config.mjs";

/* A port no other suite uses: startPreview's suites and the engine
   smoke hold their own. */
export default defineScreenReaderConfig({ port: 4400 });
