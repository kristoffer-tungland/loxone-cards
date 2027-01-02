# Branches, betas and releases

Two branches are always there:

| Branch | Holds | Takes | Released as |
|---|---|---|---|
| `main` | The released version | Fixes for it, and the next version when it is finished | `v0.20.1` |
| `develop` | The next version | New cards, features and everything else | `v0.21.0-beta.1`, a pre-release |

`main` can be released at any time, so a fix never waits for the next version. Whatever goes into `main` is merged into `develop` by the workflow [Main into develop](../.github/workflows/merge-main.yml), so the next version has every fix.

## Where does my change go?

- **A fault in the released version:** branch from `main`, pull request against `main`.
- **Everything else**, also a fault that only the next version has: branch from `develop`, pull request against `develop`.

These pull requests are squashed. A merge between `main` and `develop`, in either direction, must be a **merge commit**: after a squash, git no longer knows that the changes are the same, and the next merge conflicts.

## The version number

`package.json` has the number of the latest release, on both branches. A beta does not change it: the release workflow takes the number from the tag. So `main` and `develop` do not conflict over it.

A fix raises the last number (0.20.1 → 0.20.2), new cards and options the middle one (0.20.1 → 0.21.0). The betas of 0.21.0 are `v0.21.0-beta.1`, `v0.21.0-beta.2` and so on.

## Release a beta

1. CI is green on `develop`.
2. Publish a GitHub release with a new tag `vX.Y.Z-beta.N` on the head of `develop`, marked **Set as a pre-release**. The notes say what is new since the last beta, what has not been tested on a real Miniserver, and which PyLoxone it needs.
3. The workflow [Release](../.github/workflows/release.yml) attaches `pyloxone-cards.js`. The Marketplace (formerly HACS) offers a beta only to those who have asked for betas ([README](../README.md#trying-the-next-version)), and only while it is newer than the latest release. The demo page keeps showing the released version.

## Release a fix

1. Merge the fix into `main`, and raise the version in `package.json` and `package-lock.json` (`npm version --no-git-tag-version X.Y.Z`) in the same or a second pull request.
2. Publish a GitHub release with a new tag `vX.Y.Z` on the head of `main`.
3. Release a new beta if one is out, so that those who test it get the fix too.

## Release the next version

1. Raise the version on `develop` through a pull request, as above.
2. Open a pull request from `develop` to `main` and merge it with a **merge commit**. Do not delete `develop`.
3. Publish a GitHub release with a new tag `vX.Y.0` on the head of `main`. The notes cover everything since the last release, not only since the last beta.

`develop` goes straight on to the version after that.

## What the workflows check

- A tag with a `-` must be on `develop`, and is marked as a pre-release if that was forgotten. A tag without must be on `main`. Otherwise the release gets no file: delete the release and its tag, and make it again on the right branch.
- **Main into develop** pushes only if the merge has no conflicts and `npm run check` passes. When it fails, `develop` is untouched. Merge by hand:

  ```bash
  git fetch origin
  git switch -c merge-main origin/develop
  git merge origin/main   # resolve the conflicts and commit
  npm ci && npm run check
  ```

  Push the branch, open a pull request against `develop`, and merge it with a merge commit.
