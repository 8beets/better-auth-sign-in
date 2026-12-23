# Commit and release rules

Run `npm ci` and `npm run hooks` to activate the commit hook. Existing custom hooks take precedence.
Use Conventional Commits for every non-merge commit and squash title. Never bypass the hook.

- Use `fix(invites): keep a claimed address` for patches and `feat: add a sign-in method` for minor releases.
- Mark incompatible changes with `!` before the colon and include migration guidance.
- Other accepted types are `build`, `chore`, `ci`, `docs`, `perf`, `refactor`, `revert`, `style` and `test`.

Run `npm run typecheck` and `npm run coverage` before submitting code changes. Every line and branch is covered.
Keep the repository version at `0.0.0-development`. The Release workflow tags the verified commit and writes notes to GitHub Releases.

# Things that are easy to get wrong

- This repository is public. Keep app names, addresses and secrets out of it.
- Columns the invites plugin adds to the user need `input: false`, or people can set them through Better Auth.
- `tokens: true` puts session tokens in responses. Never serve a browser from such an instance.
