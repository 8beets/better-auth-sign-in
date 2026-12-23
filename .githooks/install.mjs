import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";

// Never redirect an existing hook setup or configure a package consumer's repo.
if (
  !process.env.CI &&
  existsSync(".git") &&
  existsSync(".githooks/commit-msg")
) {
  const git = (...args) => spawnSync("git", args, { encoding: "utf8" });
  if (git("config", "--get", "core.hooksPath").status === 1) {
    const hooks = git("rev-parse", "--git-path", "hooks").stdout.trim();
    if (
      hooks &&
      (!existsSync(hooks) ||
        readdirSync(hooks).every((name) => name.endsWith(".sample")))
    )
      git("config", "--local", "core.hooksPath", ".githooks");
  }
}
