/* Whether CI passed on main for one commit: exits 0 when its newest
   ci.yml run there succeeded, 1 with the reason otherwise. The release
   runs it in place of CI itself, since the push to main already tested
   the exact commit the tag names.

   node scripts/ci-passed.mjs <full commit sha>
   Reads GITHUB_API_URL, GITHUB_REPOSITORY and GITHUB_TOKEN. */
const [sha] = process.argv.slice(2);
const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env;

async function problem() {
  if (!sha) return "ci-passed needs the commit's full sha";

  const url = new URL(
    `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs`,
  );

  url.search = new URLSearchParams({
    head_sha: sha,
    branch: "main",
    event: "push",
  }).toString();

  const res = await fetch(url, {
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${GITHUB_TOKEN}`,
    },
    signal: AbortSignal.timeout(30_000),
  });

  if (!res.ok) return `GitHub answered ${res.status} when asked for CI runs`;

  /* The query already filters; checked again because a publish rests on
     it. Rerunning a run keeps its id, so the highest id is the newest. */
  const { workflow_runs: runs } = await res.json();

  const newest = runs
    .filter(
      (r) =>
        r.head_sha === sha && r.head_branch === "main" && r.event === "push",
    )
    .sort((a, b) => b.id - a.id)[0];

  if (!newest) return `no CI run on main for ${sha}`;

  if (newest.status !== "completed") {
    return `CI on main has not finished for ${sha}; rerun this job once it passes: ${newest.html_url}`;
  }

  if (newest.conclusion !== "success") {
    return `CI on main ended ${newest.conclusion} for ${sha}: ${newest.html_url}`;
  }

  console.log(`CI passed on main for ${sha}: ${newest.html_url}`);

  return null;
}

const reason = await problem().catch(
  (err) => `could not ask GitHub for CI runs: ${err.message}`,
);

if (reason) {
  console.log(`::error::${reason}`);
  process.exitCode = 1;
}
