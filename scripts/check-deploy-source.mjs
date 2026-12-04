// Chan deploy web tu nhanh cu hoac tu code chua commit (hosting.predeploy trong firebase.json).
import { execFileSync } from "node:child_process";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const stop = (message) => { console.error(`DUNG DEPLOY: ${message}`); process.exit(1); };

try {
  git("fetch", "--quiet", "origin", "main");
  const dirty = git("status", "--porcelain", "--", "src", "public", "index.html", "firebase.json",
    "package.json", "package-lock.json", "vite.config.ts", "tailwind.config.ts", "postcss.config.js",
    "tsconfig.json", "tsconfig.app.json", "scripts/check-deploy-source.mjs", "scripts/validate-production-env.mjs");
  if (git("rev-parse", "HEAD") !== git("rev-parse", "FETCH_HEAD")) {
    stop("code khong dung ban main moi nhat tren GitHub. Hay chuyen sang main va git pull.");
  }
  if (dirty) stop(`code web co thay doi chua commit:\n${dirty}`);
} catch (error) {
  stop(`khong kiem tra duoc voi GitHub: ${error.message}`);
}
console.log("OK: code dung ban main moi nhat.");
