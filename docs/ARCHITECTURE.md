# WIMS architecture

Requirement IDs refer to `docs/requirements/WIMS requirements.md`.

## Parts

```mermaid
flowchart LR
  subgraph phone[Phone app - Expo]
    PUI[Screens] --> PCORE[core: commands and queries]
    PCORE --> PDB[(SQLite copy)]
    PUI --> Q[Offline queue]
  end
  subgraph browser[Browser]
    WUI[Web app - React and Vite]
  end
  subgraph server[One container]
    API[Fastify API] --> SCORE[core: commands and queries]
    SCORE --> SDB[(SQLite file)]
    API --> FILES[(Photo folder)]
    JOBS[Background jobs] --> SDB
    JOBS --> FILES
    API -. serves .-> WUI
  end
  Q -- POST /api/sync --> API
  API -- GET /api/sync --> PDB
  WUI -- /api --> API
  JOBS -. optional .-> AI[AI provider]
  API -. optional .-> SMTP[Email]
```

The central idea: **the rules live once, in `packages/core`, and run in two places.** The server runs them against its database. The phone runs the same code against its own copy, so an offline move behaves exactly as it will on the server. The web app calls the server over HTTP and has no database.

## Folder layout

| Folder          | Holds                                                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/core` | Schema, commands, queries, permissions, directions wording, naming, search, duplicate matching, text, style tokens, API client types |
| `apps/server`   | Fastify, sign-in, sync, photos, AI adapters, jobs, email, backup, command line                                                       |
| `apps/web`      | React web app                                                                                                                        |
| `apps/mobile`   | Expo phone app                                                                                                                       |
| `e2e`           | Browser tests (Playwright), phone tests (Maestro), acceptance tests                                                                  |
| `scripts`       | Developer commands, secret scan, traceability generator                                                                              |

## Commands and queries

Every change is a named **command** (`item.move`, `loan.return`), and every read is a named **query** (`search`, `item.get`). Each declares:

- a Zod schema for its arguments,
- the lowest role allowed,
- a handler that runs in one transaction and must check access to every workspace it touches; the engine refuses a handler that never did,
- a REST route, such as `POST /api/items/:id/move`.

`execute()` in `packages/core/src/engine.ts` is the only way to run either one. It checks the arguments, membership, role and private places, then calls the handler. REST routes are generated from the registry, and `POST /api/sync` calls the same function, so no route can skip the check. A test walks the registry and tries every entry as a stranger, a viewer, a member and an owner; an entry without a fixture fails the test.

A record in another workspace gives the same "not found" as a record that does not exist.

Routes outside the registry (sign-in, photos, scans' AI, server settings, sync) go through `requireUser`, `requireAdmin` or the same `requireRole` function.

## Data model

SQLite through Drizzle. IDs are 32 random hex characters, made by whoever creates the record. Times are epoch milliseconds. Synced tables carry `rev`, a server-wide counter set by triggers on every insert and update.

| Table                                        | Main columns                                                                                                                                                                                  | Indexes                                        |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `user`, `session`, `account`, `verification` | Owned by the sign-in library                                                                                                                                                                  | email; token                                   |
| `accounts`                                   | userId, `isAdmin`, `disabled`                                                                                                                                                                 |                                                |
| `workspaces`                                 | name, type, address, color, icon, coverPhotoId, deletedAt, epoch                                                                                                                              |                                                |
| `memberships`                                | workspaceId, userId, role, removedAt                                                                                                                                                          | unique (workspace, user); user                 |
| `places`                                     | workspaceId, parentId, type, name, nameEdited, code, sort, wall, side, landmark, color, notes, private, allowedUserIds, transferId, deletedAt                                                 | (workspace, parent); unique code per workspace |
| `outlines`                                   | placeId, photoId, points                                                                                                                                                                      | unique (place, photo); photo                   |
| `photos`                                     | workspaceId, kind, placeId, itemId, loanId, scanId, fileKey, width, height, sourcePhotoId, crop, sort, takenBy, deletedAt                                                                     | place; item; scan                              |
| `items`                                      | workspaceId, placeId, name, category, color, brand, tags, quantity, notes, serial, purchasedOn, value, ownership, keywords, inUseBy/Since, missingBy/Since, transferId, fieldTimes, deletedAt | (workspace, place); transfer                   |
| `events`                                     | workspaceId, itemId, placeId, actorId, type, at, receivedAt, fromPlaceId, toPlaceId, data                                                                                                     | (item, at); (place, at); (workspace, at)       |
| `people`                                     | workspaceId, name, phone, email                                                                                                                                                               | workspace                                      |
| `loans`                                      | workspaceId, itemId, personId, direction, quantity, returnedQuantity, startOn, dueOn, closedAt, conditions, note, remind                                                                      | item; person; workspace                        |
| `transfers`                                  | sourceId, destId, destPlaceId, status, temporary, returnOn, summary                                                                                                                           | source; dest                                   |
| `transfer_entries`                           | transferId, kind, targetId, originalPlaceId, splitFromId                                                                                                                                      | transfer                                       |
| `comments`                                   | itemId or placeId, text, toUserIds, createdBy; seen by whoever sees that item or place, and moves with it                                                                                     |
| `packing_lists`, `packing_entries`           | name, workspaceId; itemId, packedAt, arrivedAt                                                                                                                                                | list                                           |
| `scans`                                      | workspaceId, purpose, placeId, status, suggestions, error, createdBy                                                                                                                          | workspace                                      |
| `conflicts`                                  | workspaceId, userId, kind, targetId, theirs, mine, resolvedAt                                                                                                                                 | user                                           |
| `notices`                                    | userId, workspaceId, type, data, readAt, replied                                                                                                                                              | user                                           |
| `invitations`, `one_time_tokens`             | tokenHash, expiresAt, usedAt, details                                                                                                                                                         | tokenHash                                      |
| `settings`                                   | key, value (secrets are encrypted)                                                                                                                                                            |                                                |
| `jobs`                                       | kind, payload, runAt, attempts, lockedAt, doneAt, error                                                                                                                                       | (doneAt, runAt)                                |
| `applied_ops`                                | opId, userId, result                                                                                                                                                                          | opId                                           |
| `tombstones`                                 | workspaceId, table, rowId, rev                                                                                                                                                                | (workspace, rev)                               |
| `search_docs`, `search_fts`                  | Kept current by triggers                                                                                                                                                                      | trigram full-text index                        |

`events` holds lookups, finds, moves, loans and edits in one append-only table. It serves item history, bin history and the activity list. A trigger refuses edits; only the retention job deletes.

Rules enforced in the database or in one transaction: same-workspace parents, no loops, at most 8 levels, open loans never above quantity, unique names under one parent, and unique codes in one workspace.

## Sign-in

Better Auth stores accounts, hashes passwords (scrypt) and manages sessions. WIMS wraps it in its own routes to add invitations, one-time codes, slow-down per account and per address, leaked-password checks and notices. Browsers use an HttpOnly cookie. Phones send a signed bearer token kept in secure storage. Session tokens are signed with a server secret that is not in the database, so a leaked database alone cannot be used to sign in.

Passwords are checked against a bundled list, and against Have I Been Pwned when the server can reach it. Only the first five characters of the hash are sent.

**Two-step sign-in** (ACC-13) uses the usual time-based codes (RFC 6238). A right password then gives no session, only an error with a ticket that is good for the next step, for ten minutes and five tries. A password that someone else set (ACC-14) works the same way: its ticket only allows choosing a new one. So a half-finished sign-in can't open anything, and older apps show the message and stop.

**An owner may set a member's password** (MEM-6) only if the owner owns every workspace the member belongs to, deleted ones included, and the member is not a server admin. Otherwise inviting someone would be enough to take over their other workspaces.

## Sync

1. The phone runs a command locally and adds it to its queue with an ID, a time and what it expected (for example, the place an item was moved from).
2. When connected, it sends the queue in order. The server records each ID in `applied_ops`; a repeat returns the first result and changes nothing.
3. It then asks for changes, one workspace at a time, with a cursor `epoch.role.rev`. The server returns rows changed since `rev`, and IDs to remove.
4. Rows still in the queue are applied again on top.

If the role changes or a place becomes private, the epoch or role in the cursor no longer matches, and the server sends the whole workspace again. A workspace the user has left is cleared from the phone.

| Conflict                                           | Result                                                                                              |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Two edits to the same field                        | The later clock time wins. The other value stays in the activity list                               |
| Two different moves of one item or bin             | The first to arrive stands. The second becomes a question to its user: keep this place, or use mine |
| A change to something deleted or no longer allowed | Refused, explained on the phone, and the phone's copy is refreshed                                  |

New records get IDs on the phone. Records created as a side effect get IDs derived from the command ID, so both sides agree.

A photo is a command first (`photo.add`, which makes the record), and its file is uploaded to the same ID right after. Until the file arrives, other people see a plain tile. Phones keep small copies of all photos and larger copies of place photos.

## Access rules

|                                                      | Viewer                           | Member | Owner | Server admin              |
| ---------------------------------------------------- | -------------------------------- | ------ | ----- | ------------------------- |
| Search and directions                                | Yes                              | Yes    | Yes   | Only in joined workspaces |
| History                                              | No, but own lookups are recorded | Yes    | Yes   |                           |
| Add, edit, move, lend, transfer, scan                |                                  | Yes    | Yes   |                           |
| Rename, delete or restore workspace; members; export |                                  |        | Yes   |                           |
| Accounts, addresses, AI, email, backups              |                                  |        |       | Yes                       |

Private places are visible to their creator and chosen members only. A transfer needs the member role in both workspaces.

## Photos

Phones shrink to 2,048 px, convert to JPEG and drop all metadata before upload. The server decodes again (HEIC through libheif), turns the picture upright, drops all metadata, and writes three sizes: 2,048, 1,280 and 400 px. Files sit under random names in the data volume. `GET /api/photos/:id/:size` checks membership every time. Outlines and crops are fractions from 0 to 1.

## AI

`AiProvider` has two methods, `mapRoom(images)` and `findItems(images, options)`. Adapters: `anthropic`, `google`, `openai`, `compatible`, and `fake` for tests. Replies are parsed with Zod; bad entries are dropped, and a fully malformed reply is retried once, then reported. Only pictures and a fixed instruction are sent, never names or addresses. A counter enforces the monthly limit. Suggestions are saved on the scan and become records only through `scan.accept`.

`fake` can only be chosen when `WIMS_ALLOW_FAKE_AI=1`.

## Background jobs

A loop in the server process takes rows from `jobs`: identify photos, send email, nightly clean-up (deleted records past 30 days, history past its period, unused files), and the nightly backup at 03:00. Failed jobs retry with growing delays.

## Server addresses

The server has a permanent ID and an Ed25519 key pair. The phone sends a random challenge to each address and checks the signature against the key it saved on first connection, before it sends a token to that address. It tries home first with a short timeout, then public, and tries again when the network changes. Addresses are included in every sync reply, so a change reaches phones by itself.

QR labels hold only the place ID.

## Backups

A backup is one `.tar.gz` with a copy of the database made by SQLite's backup method, the photos, the server keys and a manifest with checksums. Restoring checks the manifest, unpacks beside the live data and swaps it in at the next start; the old data is kept until the new data opens. A backup contains everything, so it must be stored safely.

## Security risks and answers

| Risk                                    | Answer                                                                                                                              |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Reading another workspace               | One shared check, and a test for every route and role                                                                               |
| Guessing passwords                      | 12 characters, leaked-password check, slow-down by account and by address                                                           |
| A stolen password                       | Two-step sign-in; codes work once, and wrong ones are slowed down for longer than passwords                                         |
| An owner taking over a member's account | Only where every workspace of the member is the owner's; the member is told, and two-step sign-in stays on                          |
| Finding out who has an account          | Same reply and similar timing for known and unknown emails                                                                          |
| Stolen database                         | Hashed passwords, codes and invitations; AI and email secrets encrypted with a key outside the database; sessions need that key too |
| Cross-site requests                     | SameSite cookies, an origin check on changes, and a strict content policy                                                           |
| Hostile uploads                         | Type is detected from content, size and pixel limits, everything is re-encoded                                                      |
| A fake server at the home address       | Signed challenge before any token is sent                                                                                           |
| AI address used to reach other machines | Only the admin can set it; redirects are refused and replies are size-limited                                                       |
| AI reply with hostile text              | Treated as plain text, length-limited, never executed                                                                               |
| Photos reveal a home's position         | Metadata removed twice                                                                                                              |
| Setup page hijack                       | Closes for good once the first account exists                                                                                       |
