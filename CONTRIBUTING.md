# Contributing

Open an issue before a large change, so we can agree on the approach. By contributing, you agree to license your work
under the [Apache License 2.0](LICENSE).

## Building

You need the Node.js version in [.nvmrc](.nvmrc) (CI also tests Node 22 and 24).

```sh
npm ci
npm run hooks          # activates the commit message check
npm run typecheck      # tsc over src and test
npm test               # Vitest
npm run coverage       # tests with coverage; every line and branch must be covered
npm run build          # dist/: ES modules, .d.ts and source maps
npm run lint:package   # builds, then checks the package with publint and Are The Types Wrong
```

The source imports its own files with `.ts` extensions; `tsc` rewrites them to `.js` in `dist/`.

## Code Quality report

CI attaches a **Code Quality** artifact to every pull request from this repository. It
compares coverage with the base commit and fails if line coverage drops or less than 80% of added executable lines are
covered. It also lists the package's packed size and, as advice only, the [Kimün](https://github.com/lnds/kimun)
health score, functions above cyclomatic complexity 15 and circular dependencies found by
[Dependency Cruiser](https://github.com/sverweij/dependency-cruiser). CI sends raw reports and thresholds to
[quality-report-action](https://github.com/8beets/quality-report-action) for evaluation.

## Changing the public API

- Export everything public from `src/index.ts`, with a doc comment.
- Cover behavior changes with tests.

## Commits

`npm run hooks` enables the [commit-msg hook](.githooks/commit-msg).
It needs only Git and standard shell tools. If you already use custom hooks, call this hook
from your existing commit-msg hook instead. CI checks every non-merge commit in a pull request.

Use [Conventional Commits](https://www.conventionalcommits.org/) for commits and squash titles.
See [AGENTS.md](AGENTS.md) for accepted types and examples. A breaking change triggers a
major release even before 1.0. Include migration instructions in the commit body.

## Releasing

After CI passes on a push to `main`, [release-action](https://github.com/8beets/release-action)
runs semantic-release, which selects the highest required bump since the last stable tag. If no commit warrants a release,
the workflow skips publishing. Otherwise it tags the verified commit and publishes notes
on [GitHub Releases](https://github.com/8beets/better-auth-sign-in/releases), with the package attached for sites to
install. If only attaching it failed, rerun the job.

Keep the repository version at `0.0.0-development`, including in the lockfile. The npm plugin
sets the release version in the runner before packaging. The workflow never commits those
changes to `main`. Git checkouts, including release tags, retain the development version.

Releases only go to GitHub until publishing to npm is turned on:

1. Publish a first version by hand, because npm needs the package to exist before step 2.
2. Configure npm trusted publishing for this repository, workflow `release.yml` and environment `npm`.
3. Set the GitHub repository variable `PUBLISH_TO_NPM` to `true`.

The semantic-release npm plugin then publishes with OIDC and automatic provenance. After a failure, check the tag and npm
before retrying. If the tag already exists, rerunning semantic-release may skip the version. Reconcile any missing
publication first.
