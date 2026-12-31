# ChronoTunes

Read [the glossary](CONTEXT.md), [the specification](spec.md) and
[the game rules](GAME_INSTRUCTIONS.md) before changing behavior. Follow
[the issue workflow](docs/agents/workflow.md) for substantial work.

- Keep game decisions and per-seat projections in `blood/game/`. The HTTP
  server and SQLite adapter in `blood/server/` call that package directly.
- Use `blood/catalog/` for import validation and provider access. Keep
  administrative commands out of browser routes.
- Render controls in Blood. Keep the English and Spanish catalogs in
  `blood/messages/` aligned. Preserve keyboard access and per-tab control.
- Use `.agents/skills/blood/` for Blood. Run `blood/scripts/sync-skill` after
  upgrading Blood and block approval until `blood/scripts/sync-skill --check` passes.
- Test with disposable SQLite files and `--sample` on loopback. Never deploy
  or contact production unless expressly asked.
- Add a regression test at the narrowest relevant boundary. Run the
  [pre-submit checks](docs/agents/commands.md#before-submitting) and report
  any failure. Do not skip tests or suppress lint or formatting errors.
