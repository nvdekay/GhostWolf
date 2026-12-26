# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Repository layout, basic commands, code style and commit conventions are in AGENTS.md:

@AGENTS.md

UI copy, error messages, code comments and docs are in Vietnamese; keep new ones Vietnamese.

## Commands beyond AGENTS.md

Local setup needs Docker, the Supabase CLI and Deno 2. `functions:serve` runs all three Edge Functions through `supabase/functions/dev-gateway.ts` on port 54329, so `.env.local` needs `VITE_FUNCTIONS_URL=http://127.0.0.1:54329`.

```bash
# Single test
npx vitest run tests/unit/engine.test.ts -t "name"
npx vitest run --config vitest.integration.config.ts tests/integration/lifecycle.test.ts
npx playwright test tests/e2e/remote-game.spec.ts --project=desktop-chromium

# Edge Function entry points are NOT covered by `npm run typecheck` (only _shared is)
deno check supabase/functions/game-command/index.ts supabase/functions/player-command/index.ts supabase/functions/voice-ice/index.ts

npm run build && npm run test:bundle   # entry chunk must stay ≤ 500 kB; keep routes lazy in src/app/App.tsx
npm run db:reset                       # re-apply all migrations locally

# Manual play against the local backend
npm run dev:host                       # browser signed in as a fake host, no Google setup needed (npm run dev must be running; uses Edge unless PW_CHANNEL is set)
npm run bots                           # 5 scripted players finish a remote game and print its log; BOT_SEED=n reuses their choices
npm run bots -- ABC234 8               # 8 scripted players join your open remote room
```

- Integration tests, E2E tests and `npm run bots` all need `db:start` and `functions:serve` running. They refuse non-local URLs (`tests/local-guard.ts`); don't bypass this with `ALLOW_REMOTE_TESTS=1` unless asked.
- `compatibility.spec.ts` runs only in the `android-chromium` and `ios-webkit` projects; every other spec runs only in `desktop-chromium`.
- Pushing to `main` deploys the frontend to production through Vercel. Backend deploys (`supabase db push`, `functions deploy`, `config push`) are manual; see README "Triển khai". Order: migrations, functions, then frontend.

## Architecture

The server is authoritative. The browser reads Postgres through RLS and Realtime, and changes room and game state only through Edge Functions or RPCs. The few direct table writes (custom roles and presets in `services/library.ts`, voice signal cleanup in `services/voice.ts`) are protected by RLS.

### Accounts

Everyone starts as an anonymous Supabase user (`src/app/session.tsx`). Hosting requires Google: `create_room` and `recover_room_host` call `gw_require_host_account()`, which reads `auth.users.raw_app_meta_data`; the UI gate is only cosmetic. `linkIdentity` upgrades the anonymous user in place, so `userId` and owned rows are kept. Tests get a host with `hostClient()` (`tests/integration/env.ts`) or `signInHost(page)` (`tests/e2e/helpers.ts`), never through the real Google page.

`gw_require_host_account()` also rejects banned hosts (`ACCOUNT_LOCKED`). Maintenance mode blocks new rooms with a trigger (`MAINTENANCE`). Operators set both, plus the notice shown by `src/app/StatusBanner.tsx`, from `admin-hub`.

### Host command path

`src/services/game.ts` → `game-command` Edge Function → engine → `commit_game` RPC.

- The client queues commands per game and sends `expectedRevision` plus a `commandId`. Network retries reuse the same `commandId` so the server can deduplicate.
- `game-command` verifies the JWT and that the caller is the room host, loads the full `GameState` from `game_secrets`, runs the engine, then `commit_game` writes state, public view, undo history, assignments and the remote projection in one transaction with a revision check.
- Undo restores a snapshot from `game_history`; the engine itself has no undo.

### Game engine (`supabase/functions/_shared/engine`)

Pure TypeScript with injected randomness, imported by Deno, by the frontend (`@engine`) and by unit tests. Keep it free of DB, Deno and browser APIs, and keep `.ts` extensions in its relative imports. `applyCommand` throws `EngineError` for illegal transitions, returned as HTTP 422.

Rule changes must keep `docs/ruleset.md`, the role text in `catalog.ts` and the engine in agreement. A new command also needs handling in `_shared/commands.ts` (allowlist, `parseGameCommand`, and an undo label that does not reveal roles or targets).

### Local vs remote rooms

`rooms.options.mode` is `local` (the host enters everything on one device) or `remote` (each player acts on their own device). Both use the same engine; remote adds an orchestration layer in `_shared/remote.ts`:

1. After each commit, `remoteProjection` turns `GameState` into a phase, per-player prompts, private knowledge and notices, stored in `remote_phases`, `game_prompts`, `private_knowledge` and `private_notices`.
2. Players submit through `src/services/player.ts` → `player-command`, which calls RPCs with the player's own JWT (never service role). Submissions are stored and do not run the engine.
3. The host's `remote.lock` makes `game-command` aggregate the submissions into ordinary engine commands (`aggregateRemoteAction`, `aggregateRemoteVote`).

Room bots fill empty seats in remote rooms. A bot is a `room_members` row with `bot = true` and no `user_id`, added by `host_add_bot`. On `remote.lock`, `game-command` fills in the bots' missing submissions through `_shared/bots.ts`; a human who has not submitted still blocks the lock (`WAITING_ACTORS`). Give bots only their own prompt and private knowledge, never `GameState`, and never reveal that a night turn belongs to a bot. These are unrelated to `tests/bots/`, whose scripted players are real anonymous users used for testing.

Auto-host rooms (`docs/bot-host.md`) have no moderator: `rooms.host_id` is null and `owner_id` is the creator, who plays like everyone else and must never pass `is_game_host`. Exactly one of the two is set (`rooms_one_authority`), so compare `host_id` with NULL in mind. Players' browsers poll the `advance` scope of `game-command` (`useDirector`); `game-command/auto.ts` lets the pure `_shared/director.ts` decide whether to wait, reopen or move on, and commits each phase once with a deterministic command id. Night deadlines and counts stay in `remote_phase_secrets`, and `advance` returns a constant `retryMs` at night, so timing cannot reveal bots or dead roles. Solo practice (`rooms.practice`) works for anonymous users. New rooms need `app_status.auto_host_enabled`, which is off by default and turned on locally by `supabase/seed.sql`.

Each remote player has one controlling device: `claim_player_session` takes over, and commands from the old session are rejected. Voice is P2P WebRTC (`VoiceRoom.tsx`), with signaling through `voice_sessions` / `voice_signals` and ICE config from `voice-ice`.

### Client state

`src/realtime/roomStore.ts` holds one ref-counted store per room, used via `useRoom`. Realtime events only trigger a debounced refetch; event payloads are never applied directly, and a (re)subscribe reloads the whole snapshot. A new table that the UI must follow needs an RLS policy, the `supabase_realtime` publication, a subscription and a loader here.

There is no router library: `src/app/nav.ts` is a reducer that saves the open room in localStorage. `HostRoom` and `PlayerRoom` are the two in-room shells; host sub-screens use `useHost()` for the snapshot and for `run(command)`.

### Secrecy rules

- Full state lives in `game_secrets` (host-only). `publicView` in `engine/views.ts` is the only source for `games.public_state`, which every member can read: never add roles, night targets, seer results or lovers there before they are revealed.
- Players can read only their own assignment, prompts, knowledge and notices.
- Edge Functions log identifiers and outcomes only, never JWTs, command bodies, roles, targets, votes or game state.

### Migrations

- Forward-only: never edit an applied migration; add a new one, even to fix or roll back.
- Postgres grants `execute` to `public` on new functions by default, so revoke it explicitly and grant only the intended role.
- RPCs raise domain errors through `gw_error`, which puts the code in the error `detail`; clients and functions read `error.details`.
- Some limits exist in both SQL and TypeScript, e.g. `gw_max_members()` and `MAX_PLAYERS`. Change them together.
- The `admin_*` functions (`20261029020000_admin_console.sql`, `20261224000000_host_games.sql`, `20261225000000_admin_hosts_feedback.sql`, `20261225010000_host_bans.sql`, `20261225020000_app_status.sql`) are called by the separate `admin-hub` project with the service-role key; signature changes must be coordinated there. `20261227000000_room_owner.sql` and `20261226000000_room_bots.sql` patch existing functions in place (bot counts, owner checks), so read their current definition from the database, not from the migration that created them.

## Further docs

- `docs/remote-play.md`: remote mode flow, design decisions and remaining work
- `docs/production-hardening.md`: security headers, rate limits, monitoring, retention, rollback and incident runbook. CSP is set in `vercel.json`, so new external origins must be added there.
