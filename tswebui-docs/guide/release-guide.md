# How to release the packages

The packages are developed in a private source repository, together with an application that uses them. The public repository [github.com/janbkrejci/TSWebUI-a2ui](https://github.com/janbkrejci/TSWebUI-a2ui) is an export of it: one commit per release. The packages are published to [npmjs.org](https://www.npmjs.com/org/tswebui) from the public repository, with provenance, and its GitHub Pages serve the catalog, the showcase and these guides.

The export holds the packages, the showcase, the templates, these guides, the release scripts (`scripts/kit/`), the Agent Skill and the root files of the public repository (README, LICENSE, NOTICE, its `package.json` and workspace, the TypeScript, Vitest and Biome configuration and the GitHub workflows). One list in the source repository decides what is exported; nothing else leaves it.

## Once: the public repository

Create `janbkrejci/TSWebUI-a2ui` on GitHub, public and empty: no README, no licence, no `.gitignore`. The first release creates its branch `main`.

## Once: the trusted publisher

`release.yml` publishes by npm trusted publishing: npm signs in with the OIDC identity of the GitHub workflow, and no token is stored anywhere. Trusted publishing needs npm 11.5.1 or later; Node 22 ships npm 10, so `release.yml` upgrades npm itself before it publishes.

1. On npmjs.org, create the organisation `tswebui` if it does not exist yet. The packages are published under its scope `@tswebui`.
2. A trusted publisher can only be set up for a package that already exists. The six packages exist. A new package is published once by hand with a token: `npm login`, then `npm publish <tarball> --access public` from a computer. Then add its trusted publisher as in step 3.
3. For each package, add the trusted publisher. With a current npm 11 (`npm install -g npm@latest`), after `npm login` with two-factor authentication:

   ```sh
   for package in protocol schemas renderer catalog react agent; do
     npm trust github "@tswebui/$package" --repo janbkrejci/TSWebUI-a2ui --file release.yml --allow-publish
   done
   ```

   The same on npmjs.com: the package → Settings → Trusted publishing → GitHub Actions, repository `janbkrejci/TSWebUI-a2ui`, workflow `release.yml`, no environment.
4. Recommended: then, in each package's Settings → Publishing access, choose **Require two-factor authentication and disallow tokens**, and delete the repository secret `NPM_TOKEN` if it exists.

## Once: the deploy key

The source repository's CI pushes each release with an SSH deploy key that may write to the public repository and to nothing else.

1. Create the key without a passphrase:

   ```sh
   ssh-keygen -t ed25519 -N "" -C "tswebui release" -f tswebui-deploy
   ```

2. In the public repository, under Settings → Deploy keys, add the content of `tswebui-deploy.pub` and tick **Allow write access**.
3. In the source repository's CI, save the content of the private key `tswebui-deploy` as the secret `PUBLIC_REPO_DEPLOY_KEY`.
4. Optionally set the CI variable `PUBLIC_REPO_AUTHOR_EMAIL` to the address of the release commits. The default is the GitHub noreply address `janbkrejci@users.noreply.github.com`; never use a private address.
5. Delete both local key files.

## Once: GitHub Pages

In the public repository, under Settings → Pages, choose Source: **GitHub Actions**. After the first push to `main` the workflow `pages.yml` serves:

- the catalog at its `catalogId`, [https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json](https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json), with `rules.txt`, `llms.txt` and the examples beside it,
- the showcase at [/TSWebUI-a2ui/showcase/](https://janbkrejci.github.io/TSWebUI-a2ui/showcase/),
- these guides at [/TSWebUI-a2ui/docs/](https://janbkrejci.github.io/TSWebUI-a2ui/docs/).

`corepack pnpm kit:site <dir>` builds the same site locally.

## Each release

1. Choose the version by the rules in the [changelog](../../packages/CHANGELOG.md).
2. In the source repository, set it in `KIT_VERSION` (`scripts/kit/pack.ts`), in the `version` of the six `packages/*/package.json` and in the three `package.json` files under `templates/`.
3. In `packages/CHANGELOG.md`, rename "Unreleased" to the version and add a new, empty "Unreleased" above it. The release refuses a version without its section in the changelog. The section also becomes the text of the GitHub Release.
4. Try the release. It publishes to a registry on your computer only:

   ```sh
   corepack pnpm kit:build && corepack pnpm kit:pack && corepack pnpm kit:rehearse
   ```

5. Merge the change, then tag the merged commit in the source repository:

   ```sh
   git tag kit-v0.2.0
   git push origin kit-v0.2.0
   ```

6. The source repository's CI builds the packages and tries both templates as in step 4. Then it exports the public tree (`corepack pnpm kit:export <dir>` shows the same tree locally), commits it as "Release 0.2.0" on top of `main` of the public repository, tags the commit `v0.2.0` and pushes both with the deploy key. It refuses a version whose tag `v<version>` the public repository already has, and it never forces a push.
7. In the public repository, the push starts three GitHub workflows:
   - `ci.yml` installs, runs `corepack pnpm verify` (lint, types, every package test, the catalog check), builds and packs the packages, tries both templates and builds the showcase. It also runs on every push and pull request.
   - `release.yml`, on the tag `v0.2.0`, runs the checks of `ci.yml` and then publishes the six packages to npmjs.org with provenance (trusted publishing, no token). It skips a package whose version is already published. After publishing, it creates the GitHub Release `v0.2.0`, titled `0.2.0`, whose text is the section `[0.2.0]` of the changelog with the line `npm install @tswebui/react@0.2.0`; `corepack pnpm kit:release-notes 0.2.0` prints the same text locally. It leaves a release that already exists as it is.
   - `pages.yml`, on `main`, deploys the catalog, the showcase and the guides to GitHub Pages.

## Try the export locally

```sh
corepack pnpm kit:export /tmp/tswebui-public
cd /tmp/tswebui-public
git init
corepack pnpm install --frozen-lockfile
corepack pnpm verify
```

The folder must be empty or missing. The source repository's slow test does the same and also builds, packs, tries both templates and builds the showcase and the site: `KIT_EXPORT_FULL=1 corepack pnpm vitest run scripts/kit/export.test.ts`.

## When it fails

- The source repository's workflow failed before the push: nothing reached the public repository. Fix the cause and run the workflow again.
- The public `release.yml` or `pages.yml` failed after the push: run the failed workflow again. The publish step skips the packages that are already published and never overwrites a version.
- `release.yml` fails at publishing with a sign-in error (`ENEEDAUTH`, or a 404 on the publish): the package has no trusted publisher, or its repository or workflow differs from `janbkrejci/TSWebUI-a2ui` and `release.yml`. Fix the trusted publisher on npmjs.org, then run the workflow again; it skips the packages that are already published.
- The GitHub Release step of `release.yml` fails (for example, the changelog has no section of the version): fix the cause and run the workflow again. The publish step skips the packages that are already published, and the release step skips a release that already exists.

Never move a tag whose version is published, not even in part: the packages would come from different commits. Release a new version instead.
