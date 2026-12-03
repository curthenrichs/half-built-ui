/* Runs a server and takes it down with whoever started it. The starter
   holds this process's stdin open and never writes to it; when the
   starter dies, however it dies, the pipe closes and the server's whole
   process tree is stopped. An exit handler in the starter could not do
   that: a killed test run never gets to run one.

   node preview-guard.mjs <command> [...args] */
import { spawn, spawnSync } from "node:child_process";
import process from "node:process";

const [command, ...args] = process.argv.slice(2);

const server = spawn(command, args, {
  shell: true,
  stdio: ["ignore", "ignore", "inherit"],
});

server.on("exit", (code) => process.exit(code ?? 1));

function stop() {
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], {
      stdio: "ignore",
    });

    process.exit(0);
  }

  /* startPreview detaches the guard, so it leads the group the server is
     in: this stops both. */
  process.kill(-process.pid, "SIGTERM");
}

process.stdin.on("end", stop);
process.stdin.on("error", stop);
process.stdin.resume();
