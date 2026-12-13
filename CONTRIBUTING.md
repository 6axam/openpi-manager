# Contributing

Thanks for helping keep Pi tooling free!

1. `npm install`, then build a dev client (`npx expo run:android` / `run:ios`).
2. Keep shell logic in `src/lib/pi/*` and parsing in pure, exported functions with tests in `src/lib/__tests__`.
3. Always quote user input with `q()` from `src/lib/shell.ts`. Never interpolate raw strings into commands.
4. Give every command a `tag`, and add a matching response to `DemoTransport` so the feature works in demo mode.
5. Before opening a PR, run `npm test` and `npm run typecheck`.
6. Use Conventional Commits (`feat:`, `fix:`, `docs:` …).
