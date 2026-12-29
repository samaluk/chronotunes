# Contributing to ChronoTunes

Read [the README](README.md) and check existing issues before starting.
Use a GitHub issue for a substantial change. Agree on the behavior and work
one reviewable slice at a time. A small, explicit fix can go straight to a
pull request.

## Local workflow

Install the [host prerequisites](README.md#try-a-game-locally). With mise on
your path, install the project tools and local Git hooks.

```sh
mise trust
mise install
mise exec -- hk install --mise
```

Pre-commit checks browser sources, Python formatting and lint, shell scripts
and workflows. Commit messages use Conventional Commits. Pre-push runs the
native suite and then the browser journeys. See the
[verification commands](docs/agents/commands.md) for Chromium setup and
focused checks.

## Changes and reviews

- Start with a failing test that demonstrates the behavior. Use Blood tests
  for rules, storage and rendering, the HTTP/SSE suite for multiple clients,
  and Chromium for real browser interactions.
- Exercise both languages and keyboard navigation for UI changes. Use the
  sample SDK and temporary databases for automated tests.
- Keep audio, publisher-curated catalogs, real player data, credentials and
  local databases out of commits. See [the security policy](SECURITY.md)
  for private vulnerability reports.
- Describe the problem, the change and how you verified it. Include the
  relevant tests in the commit that changes the behavior. Run the
  [pre-submit checks](docs/agents/commands.md#before-submitting) before
  opening a pull request.
