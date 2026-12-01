#!/usr/bin/env bash
# Readies a Mac for a hands-on VoiceOver session with the screen-reader
# suites in site/sr: the nightly flows (consent.sr.ts) and the
# live-region diagnostic (live-regions.diag.ts). Run it from anywhere in
# a checkout: `bash site/sr/mac-setup.sh`. It installs, builds the site,
# fetches WebKit and readies VoiceOver for automation, then prints the
# commands for the session. It runs nothing that takes over the screen
# reader.
set -euo pipefail

cd "$(dirname "$0")/../.."

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "mac-setup.sh: macOS only." >&2
  exit 1
fi

# Node 22.18 or later: the fixture server runs TypeScript through
# Node's type stripping.
node_ok() {
  command -v node >/dev/null &&
    node -e 'const [a, b] = process.versions.node.split(".").map(Number);
      process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1);'
}

if ! node_ok; then
  if command -v brew >/dev/null; then
    brew install node@22
    PATH="$(brew --prefix node@22)/bin:$PATH"
    export PATH
  fi

  if ! node_ok; then
    echo "mac-setup.sh: install Node 22.18 or later (nodejs.org), then rerun." >&2
    exit 1
  fi
fi

# The same @guidepup/setup the nightly workflow pins, read from it so
# the two never drift.
SETUP="$(grep -o '@guidepup/setup@[0-9.]*' .github/workflows/screen-readers.yml | head -1)"

if [[ -z "$SETUP" ]]; then
  echo "mac-setup.sh: no @guidepup/setup pin in screen-readers.yml." >&2
  exit 1
fi

PUPPETEER_SKIP_DOWNLOAD=1 npm ci
npm run build:site
npx playwright install webkit

# Without --ci, setup is interactive on a desktop: where macOS will not
# let it write a permission itself, it says which System Settings switch
# to turn on (VoiceOver's "Allow VoiceOver to be controlled with
# AppleScript", and Accessibility and Automation for the terminal).
npx --yes "$SETUP" setup
npx --yes "$SETUP" install voiceover

cat <<'EOF'

Ready. The session, from the checkout root:

  1. Hands-on pass in real Safari, VoiceOver on (Cmd+F5) with
     its caption panel showing:
       npm run sr:fixtures --workspace site    (leaves it serving)
       open -a Safari http://127.0.0.1:4401/live-regions/    (a second terminal)
     and the live site: https://ui.half-built-robots.com/cookies/
     Press Save twice on each; note what VoiceOver says. Stop the
     fixture server (Ctrl+C) before step 3, which starts its own.

  2. The nightly flows, ten times over, no retries:
       npm run test:sr --workspace site -- --project voiceover --repeat-each 10 --retries 0

  3. The live-region diagnostic (about 20 minutes at 10 trials):
       npm run test:sr:diag --workspace site -- --project voiceover
     SR_TRIALS, SR_HEAR_MS and SR_GAP_MS tune it.

Results land in site/sr/results/ (live-regions-summary.txt for 3).
Step 3 cleans that folder, so copy out 2's results first.
EOF
