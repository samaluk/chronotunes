# ChronoTunes commands

Run commands from the repository root. Install the
[host prerequisites](../../README.md#try-a-game-locally) first.
`mise exec --` selects the pinned tools if mise is not activated in the shell.

## Setup

```sh
mise trust
mise bootstrap --only packages,tools
mise exec -- hk install --mise
```

Use a system Chromium or Google Chrome, or set `CHROMIUM` to an executable's
absolute path. To install just the headless shell and its Linux dependencies,
use the same Playwright version as [the runner](../../blood/tests/browser.py).

```sh
mise exec -- uvx --from playwright==1.66.1 playwright install --with-deps --only-shell chromium
```

## Before submitting

```sh
mise exec -- hk validate
mise exec -- hk check --all
blood/scripts/native
mise exec -- uv run --no-project blood/tests/browser.py
git diff --exit-code -- blood/package.lock blood/toolchain/mise.lock
```

The native script checks the browser source list and runtime digest. It installs
locked Blood and WASI tools in the user's cache, verifies package dependencies,
runs the Blood checker, linter and native tests, builds the preferences module
and server, then exercises the server with independent HTTP/SSE clients.

The Chromium tests launch their own sample servers. They block external page
requests and use a fresh SQLite file per test. No background server or provider
credentials are needed. To exercise both suites through the push hook, run
`mise exec -- hk run pre-push --all </dev/null`.

## Focused checks

```sh
python3 -B blood/tests/source.py
mise exec -- ruff check blood/tests
mise exec -- ruff format --check blood/tests
mise exec -- shellcheck blood/scripts/native
mise exec -- actionlint
```

After a native build, run the protocol suite or an individual browser case.

```sh
python3 -B blood/tests/protocol.py
mise exec -- uv run --no-project blood/tests/browser.py Recovery.test_restart
```

## CI

Pull requests and pushes to `master` run **Blood check, lint & native tests**
and **Blood Chromium E2E checks** on GitHub-hosted Ubuntu. The second job
uses the first job's server and preferences module. The build artifact is
retained for 30 days to support independent Chromium reruns.
