/* The live-region variants the VoiceOver diagnostic compares
   (live-regions.diag.ts). Each one is a bare page with a Save button
   and a status line, written a different way, so a run can tell which
   writes VoiceOver speaks and which it drops. A is the pattern the
   cookies page ships (ConsentSettings plus announce()); the rest each
   change one thing. The diagnostic also runs the real cookies page,
   so A can be checked against the page it copies.

   Shared by the fixture server (server.ts), which renders the markup,
   and the spec, which drives it. Node runs these files with its type
   stripping, so they hold no TypeScript that needs compiling. */

export const FIXTURE_PORT = 4401;

/* ConsentSettings' default savedLine and ConsentBanner's allDone. */
export const SAVED_LINE = "Your cookie settings were saved.";
export const DONE_LINE = "You've allowed all cookies.";

export interface Variant {
  id: string;
  /* What the variant does, as the page's heading and the run summary
     say it. */
  name: string;
  /* Saves per page load: two (the first save and the repeat), or one
     where the first save moves focus off the button. */
  presses: 1 | 2;
  /* The words the spec listens for. */
  line: string;
}

export const VARIANTS: readonly Variant[] = [
  {
    id: "A",
    name: "status, announce(): the shipped pattern",
    presses: 2,
    line: SAVED_LINE,
  },
  {
    id: "B",
    name: "status, cleared, then written 150 ms later",
    presses: 2,
    line: SAVED_LINE,
  },
  {
    id: "C",
    name: "alert, announce()",
    presses: 2,
    line: SAVED_LINE,
  },
  {
    id: "D",
    name: "status, announce() 500 ms after the press",
    presses: 2,
    line: SAVED_LINE,
  },
  {
    id: "E",
    name: "status, new words on every save (control)",
    presses: 2,
    line: SAVED_LINE,
  },
  {
    id: "F",
    name: "status panel shown and focused: the banner's pattern",
    presses: 1,
    line: DONE_LINE,
  },
  {
    id: "G",
    name: "status, a new paragraph swapped in on every save",
    presses: 2,
    line: SAVED_LINE,
  },
];
