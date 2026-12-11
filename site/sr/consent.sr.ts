/* The consent flows under a real screen reader, from the tooling kit:
   the banner on the home page and on /privacy/, and the settings on
   /cookies/, with the components' default copy, which this site keeps.
   /privacy/ is the quiet page: nothing on it reacts to the choice,
   where the home's YouTube and code demos do. */
import { consentFlows } from "@half-built/tooling/test-kit/screen-readers/consent-flows.mjs";

consentFlows({ bannerPath: ["/", "/privacy/"] });
