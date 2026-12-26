# WIMS status

Updated: 2026-12-26 | Stage: 2 to 4 of 7 | Next action: get the Android emulator and iPhone simulator jobs green, tag `stage-2`, `stage-3` and `stage-4`, then stage 5

## Stages

| Stage                                 | State       | Progress                                                     | Evidence                                                                |
| ------------------------------------- | ----------- | ------------------------------------------------------------ | ----------------------------------------------------------------------- |
| 1 Documents and foundation            | Done        | All tasks                                                    | Tag `stage-1`, CI run 51925610755 (all jobs, with the Android test app) |
| 2 Accounts, workspaces, places, items | In progress | Server, web app and phone screens done; waiting for green CI | Core 135, server 81, phone 20, browser 39                               |
| 3 Finding, history, moves, loans      | In progress | Rules, sync, server, web and phone screens done; same CI run | Same runs                                                               |
| 4 AI and photos                       | In progress | Server, web app and phone screens done; same run             |                                                                         |
| 5 "Should" requirements               | Not started |                                                              |                                                                         |
| 6 Quality                             | Not started |                                                              |                                                                         |
| 7 Release                             | Not started |                                                              |                                                                         |

## Current stage tasks

- [x] 2.1 Core engine
- [x] 2.2 Setup, sign-in, invitations, passwords, codes
- [x] 2.3 Workspaces and members
- [x] 2.4 Places
- [x] 2.5 Items, Unsorted, restore, photos
- [x] 2.6 Search
- [x] 2.7 Addresses and identity
- [x] 2.8 Backup and restore
- [x] 2.9 Web screens
- [x] 2.10 Phone screens
- [x] 4.1 AI services, settings and test
- [x] 4.2 Jobs, answers checked, duplicates
- [x] 4.3 Whole shelf, on web and phone
- [x] 4.4 One item from a photo, on web and phone
- [x] 4.5 Room scan on the phone (recording itself never tried on a real phone; its video is replaced by a stand-in in tests)
- [x] 4.6 Review and upload on the web

## Decisions made by Claude

| #   | Date       | Question                                 | Choice                                                                                                                                       | Why                                                                                                 | How to reverse                               |
| --- | ---------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 1   | 2026-12-26 | Where do the rules live?                 | Once, in `packages/core`, run by the server and by the phone                                                                                 | Offline changes then behave exactly like online ones, and one access check covers both              | Hard to reverse                              |
| 2   | 2026-12-26 | Background jobs in their own process?    | One process in one container                                                                                                                 | The brief asks for one container; the requirements suggested a separate process                     | Start the job loop from its own entry file   |
| 3   | 2026-12-26 | Expo version                             | SDK 58                                                                                                                                       | 59 was only a preview, and the brief asks for the current stable one                                | Upgrade with Expo's guide                    |
| 4   | 2026-12-26 | TypeScript version                       | 6.0                                                                                                                                          | The lint tool does not support newer ones yet                                                       | Raise the version when it does               |
| 5   | 2026-12-26 | Sign-in library                          | Better Auth behind our own routes; telemetry off                                                                                             | Maintained, works with SQLite; our routes add invitations, codes and slow-down                      | Replace `apps/server/src/auth.ts`            |
| 6   | 2026-12-26 | Very new packages                        | Nothing published in the last 24 hours                                                                                                       | Protects against hijacked packages                                                                  | `minimumReleaseAge` in `pnpm-workspace.yaml` |
| 7   | 2026-12-26 | S3 storage for photos                    | Left out                                                                                                                                     | Not a numbered requirement, and a folder is enough for a home                                       | Add a second file store in `photos.ts`       |
| 8   | 2026-12-26 | Item history and activity                | One append-only `events` table for both                                                                                                      | One source of truth, nothing to keep in step                                                        | Views can split it                           |
| 9   | 2026-12-26 | Two people edit one field                | Later clock time wins; the other value stays in the history                                                                                  | Nobody is stopped by a question about a small edit                                                  | `mergeEdit` in `engine.ts`                   |
| 10  | 2026-12-26 | Unconfirmed email address                | Does not block sign-in                                                                                                                       | A home server may have no email at all                                                              | A setting in `auth.ts`                       |
| 11  | 2026-12-26 | Dates in "looked for it on Tuesday"      | The phone shows weekday and date                                                                                                             | "Tuesday" alone is unclear after a week; slightly different from picture 03                         | `dates.ts` in core                           |
| 12  | 2026-12-26 | Borrowed item given back                 | Leaves the item list but keeps its loan history, and is not in "deleted items"                                                               | It is no longer in the house, but the record matters                                                | `loan.return` in core                        |
| 13  | 2026-12-26 | What may viewers record?                 | Only that they looked                                                                                                                        | They cannot change anything, but AUD-1 wants every lookup                                           | Role in `item.look`                          |
| 14  | 2026-12-26 | Owner's name in the mockups              | "Maya" in the public copy                                                                                                                    | The repository is public                                                                            | Originals stay outside the repository        |
| 15  | 2026-12-26 | Ports                                    | 7430 server, 7431 web development, 7433 test mail                                                                                            | None were in use                                                                                    | `.env` and compose files                     |
| 16  | 2026-12-26 | App ID                                   | `app.homeitems.mobile`                                                                                                                       | Must be permanent and must not contain the display name                                             | Cannot be changed after release              |
| 17  | 2026-12-26 | Session on phone and web                 | One session record; a cookie on the web, the same token as a bearer header on the phone                                                      | One place to list and end devices                                                                   | `auth.ts`                                    |
| 18  | 2026-12-26 | Restoring from the web page              | Needs the password again, and the server swaps its data in place                                                                             | A stolen open session must not replace or download everything                                       | `routes-admin.ts`                            |
| 19  | 2026-12-26 | Saved keys when an address changes       | The saved AI, mail or sign-in key is dropped, and asked for again                                                                            | Otherwise a key could be sent to a new, wrong address                                               | `routes-admin.ts`                            |
| 20  | 2026-12-26 | Invitation links                         | Shown once, only a fingerprint is stored                                                                                                     | A copy of the database then holds no working links                                                  | `routes-auth.ts`                             |
| 21  | 2026-12-26 | Email before an address is set           | Refused with an explanation                                                                                                                  | Messages contain links, which would lead nowhere                                                    | `settings.ts`                                |
| 22  | 2026-12-26 | Test APK and release APK                 | The test one uses a public test key, so it can't be updated into the release one                                                             | The release key stays out of ordinary builds                                                        | `ci.yml`                                     |
| 23  | 2026-12-26 | Panels on the phone                      | Drawn in one layer above all screens, not as the system's own pop-ups                                                                        | A panel can then open over another one on both phone systems                                        | `SheetLayer` in `ui.tsx`                     |
| 24  | 2026-12-26 | Address typed at first sign-in           | Kept as a last resort beside the server's own two addresses                                                                                  | A server with no addresses set yet stays reachable                                                  | `Connection` in `net.ts`                     |
| 25  | 2026-12-26 | Phone app in a browser                   | A browser build exists, only for tests and pictures                                                                                          | Runs the app's own code against a real server in seconds; real phone systems get a short test in CI | `scripts/phone-web.mjs`                      |
| 26  | 2026-12-26 | Web component tests                      | None; the web app is tested in a real browser                                                                                                | The same checks, closer to real use                                                                 | Add Vitest to `apps/web`                     |
| 27  | 2026-12-26 | Messages someone turned off              | Hidden from the list and the count, but still kept                                                                                           | Turning them on again shows what was missed                                                         | `wantedNotices` in core                      |
| 28  | 2026-12-26 | How the AI services are called           | Anthropic by its own library; Google and OpenAI by their current interfaces, told not to store anything; others by the common chat interface | Current interfaces, and as little as possible kept elsewhere                                        | `apps/server/src/ai/providers.ts`            |
| 29  | 2026-12-26 | AI models                                | Anthropic starts with `claude-opus-5-6`, which keeps requests for 30 days; Google and OpenAI need a model name typed in                      | A wrong guess would fail or cost more than expected                                                 | Server settings                              |
| 30  | 2026-12-26 | When Claude declines a photo             | Anthropic may answer with another of its models instead                                                                                      | Fewer photos fail for no clear reason                                                               | `fallbacks` in `providers.ts`                |
| 31  | 2026-12-26 | Agreeing to AI                           | Asked once per person, and again when the service or its address changes                                                                     | People must know who gets their photos                                                              | `routes-scans.ts`                            |
| 32  | 2026-12-26 | Monthly AI limit                         | Counts every photo sent, also when it is sent again                                                                                          | That is what costs money                                                                            | `apps/server/src/ai/index.ts`                |
| 33  | 2026-12-26 | Suggestions for one item                 | Nothing is stored until the person saves; without a connection the name is typed                                                             | Simpler, and no half-finished items                                                                 | `identify-item` route                        |
| 34  | 2026-12-26 | Things no longer on a photographed shelf | Listed, but nothing is moved unless ticked                                                                                                   | The photo may simply not show them                                                                  | `apps/web/src/pages/scan.tsx`                |
| 35  | 2026-12-26 | Which pictures of a video are used       | The phone compares small pictures by how much detail they keep, and takes the best one of every few seconds, at most as many as a scan holds | Works offline, and the video never leaves the phone                                                 | `frames.ts` in core                          |
| 36  | 2026-12-26 | Keeping a room video                     | Deleted after the review, unless the person ticks to keep it on that phone                                                                   | Private by default                                                                                  | `settleVideo` in `capture.tsx`               |
| 37  | 2026-12-26 | The Add button on the phone              | Opens the camera at once; everything else is under "Other ways"                                                                              | One tap to a photo, as in picture 05a                                                               | `capture.tsx`                                |

## Needs the owner

| Item | Why | Exact steps | What works without it |
| ---- | --- | ----------- | --------------------- |

## Known problems

None recorded.

## Log (newest first, one line per finished task)

- 2026-12-26: Photos on the phone: camera, whole shelf, one item, room scan from video or photos, review, waiting without a connection, kept videos. 7 more core tests, 4 more component tests, 4 more browser tests. The Android test app builds in CI.
- 2026-12-26: AI on the server (four kinds of service and a pretend one for tests) with 24 tests, and on the web: photo of a shelf or room, review, fix, draw, merge, split, undo, with 7 browser tests. Real AI services were not called. Fixed: the server settings page lost its messages after saving.
- 2026-12-26: Phone app for all of stages 2 and 3, with 16 component tests, and browser tests of two phones syncing through a real server. Each browser test file now gets its own server in Docker too. Fixed: loan reminders were off for new accounts.
- 2026-12-26: Web app for all of stages 2 and 3, label sheets and server settings, with 23 browser tests that include accessibility rules.
- 2026-12-26: Stage 1 finished and tagged.
- 2026-12-26: Server sign-in, invitations, settings, sync, photos and backup code, with 35 API tests.
- 2026-12-26: Docker files for use, development and tests; `pnpm test:docker` passes.
- 2026-12-26: First web and phone app, server with `/health` and signed identity.
- 2026-12-26: Shared rules for places, items, moves, loans, transfers, scans, search and sync, with an access test for every command and query.
- 2026-12-26: Architecture, design and plan documents; requirements and mockups copied without the owner's name.
