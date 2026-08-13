# Contributing

Thanks for taking the time. This package is small on purpose, so contributing to
it is mostly a matter of running `make check` before you push.

## Getting started

```bash
git clone https://github.com/ast-metrics/ast-metrics-bridge-javascript
cd ast-metrics-bridge-javascript
make check
```

There is nothing to install: the package has no dependency, and the suite runs on
the test runner built into Node (`node --test`, Node 18 and later).

## Making a change

- Branch off `main`, one topic per pull request.
- Add a test in `test/*.test.js`. Files matching that pattern are picked up
  automatically.
- Run `make check`. CI runs the same target on Linux, macOS and Windows.
- Write commit messages in the imperative: "handle a missing binary", not
  "handled" or "fixes".

## Three constraints worth knowing

**No dependency, ever.** This package is installed by other people's projects,
often in CI, sometimes behind a proxy. Every dependency is one more thing that
can break an install that has nothing to do with metrics. The download, the
proxy tunnel and the tests are all written against the standard library, and
`package.json` declares Node 14.17 as the floor.

**The command line is passed through untouched.** The analyzer owns its
arguments, its help and its exit codes. If you feel like rewriting an argument
here, the change probably belongs in the analyzer instead. One exception is
worth remembering: `--non-interactive` used to be injected by the PHP bridge, and
must not be injected here, because plain output has been the default since
v0.41.0 and the flag now prints a deprecation warning.

**A broken binary must never reach the cache.** Downloads land on a temporary
file, are checked against a minimum size, then renamed. A truncated download, an
HTML error page from a proxy or a 404 body would otherwise be cached forever and
fail on every later run.

## Where things live

| Path | What |
| --- | --- |
| `bin/ast-metrics.js` | The entry point installed as `node_modules/.bin/ast-metrics` |
| `lib/binary.js` | Resolving, downloading and caching the analyzer |
| `lib/download.js` | HTTP, redirects and proxy support, on the standard library |
| `lib/platform.js` | Mapping `process.platform` to the release asset names |
| `lib/runner.js` | Running the binary, forwarding signals and the exit code |
| `lib/version.js` | The pinned analyzer version, rewritten by the release pipeline |
| `scripts/postinstall.js` | Warms the cache at install time, never fails an install |
| `test/` | The suite, on `node --test` |

Analyzer bugs (the metrics themselves, the reports, the rulesets) belong in
[ast-metrics/ast-metrics](https://github.com/ast-metrics/ast-metrics). This
repository is only the Node.js bridge: installing the binary and running it.

## Releasing

Nothing to do by hand. The `distribute` workflow of the analyzer, on every
release, rewrites `PINNED_VERSION` in `lib/version.js` and the `version` field of
`package.json`, commits, and tags this repository. The tag triggers
`.github/workflows/publish.yml`, which publishes to npm. Both repositories
therefore stay on the same version number, which is what makes
`ast-metrics@0.41.1` a promise about the analyzer and not just about the wrapper.

There is no npm token to look for: the package declares this repository and this
workflow file as its trusted publisher, so the run authenticates over OIDC and
npm attaches a provenance attestation on its own. Renaming `publish.yml`, or
moving the repository, therefore breaks publishing until the trusted publisher is
updated on npmjs.com.

## Reporting a bug

Include the output of `npx ast-metrics version`, your Node version, your
platform, and the exact command line you ran. If the download is what fails, the
full stderr output is the useful part.

By contributing, you agree that your work is released under the
[MIT license](LICENSE).
