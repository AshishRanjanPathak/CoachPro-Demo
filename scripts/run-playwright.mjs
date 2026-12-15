import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PORT = 3108;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const VAULT_FILE = path.join(os.tmpdir(), "coachpro-bonobo-auth-vault-v1.json");
const SUNDAY_RPE_FILE = path.join(os.tmpdir(), "coachpro-bonobo-sunday-rpe-v1.json");

function resetLocalVault() {
  for (const file of [VAULT_FILE, SUNDAY_RPE_FILE]) {
    try {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch {
      // Ignore cleanup errors if file does not exist
    }
  }
}

async function waitForHealth(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}/api/health`);
}

function killProcessTree(pid) {
  if (!pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Ignore already-dead process
      }
    }
  }
}

async function main() {
  resetLocalVault();

  const server = spawn(
    process.execPath,
    [path.join("node_modules", "next", "dist", "bin", "next"), "start", "-p", String(PORT)],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        SEED_DEMO_ACCOUNTS: "true",
        DATABASE_URL: "",
        DATABASE_URL_POOLED: "",
      },
    }
  );

  let exitCode = 1;
  try {
    await waitForHealth(BASE_URL);
    const extraArgs = process.argv.slice(2);
    const result = spawnSync(
      process.execPath,
      [path.join("node_modules", "@playwright", "test", "cli.js"), "test", "--reporter=list", ...extraArgs],
      {
        stdio: "inherit",
        env: {
          ...process.env,
          PW_EXTERNAL_SERVER: "1",
          PW_BASE_URL: BASE_URL,
        },
      }
    );
    exitCode = typeof result.status === "number" ? result.status : 1;
  } finally {
    killProcessTree(server.pid);
    resetLocalVault();
  }

  process.exit(exitCode);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
