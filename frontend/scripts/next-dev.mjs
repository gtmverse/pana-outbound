/**
 * Start Next.js without DEBUG=* (or any DEBUG value).
 * Node/Cursor often inject DEBUG, which makes Tailwind JIT log every step
 * and can stretch a normal ~2–3s compile into 15s+ on Windows.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, "..");
const nextBin = path.join(
  frontendRoot,
  "node_modules",
  "next",
  "dist",
  "bin",
  "next",
);

const env = { ...process.env };
delete env.DEBUG;
delete env.NODE_DEBUG;

const args = process.argv.slice(2);
const child = spawn(process.execPath, [nextBin, ...args], {
  cwd: frontendRoot,
  env,
  stdio: "inherit",
  windowsHide: true,
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
