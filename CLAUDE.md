# WIMS, for Claude

Self-hosted app that records where a family keeps things. Read this, then `STATUS.md`, then run `git log -10` and `git status`, and carry on from "Next action".

## Commands

| Task                          | Command                                       |
| ----------------------------- | --------------------------------------------- |
| Install                       | `pnpm install`                                |
| Types, lint, format check     | `pnpm check`                                  |
| Unit, API and component tests | `pnpm test`                                   |
| Everything, in Docker         | `pnpm test:docker`                            |
| Start development             | `pnpm dev` (Docker, live reload)              |
| Load sample data              | `pnpm sample`                                 |
| Back up / restore             | `pnpm backup` / `pnpm restore <file>`         |
| Rebuild traceability          | `pnpm trace`                                  |
| Secret scan                   | `pnpm secrets`                                |
| New migration                 | `pnpm --filter @wims/server migration <name>` |

## Conventions

- TypeScript strict. `packages/core` has no Node, React or browser imports.
- Every change is a command and every read is a query in `packages/core/src`. Add a fixture to the access matrix test for each new one.
- Commands must behave the same on phone and server. Use `ctx.id('suffix')` for new side records, never a random ID, and `ctx.at` for the time.
- Put requirement IDs in test titles, and in a comment where the code lives (`// BLK-7`). `pnpm trace` builds `docs/TRACEABILITY.md` from them.
- All shown text goes through `t('English text {value}', { value })`. Wording is short and plain, in sentence case.
- Colors and sizes come from `packages/core/src/tokens.ts`.
- The display name is `APP_NAME` in `packages/core/src/config.ts`. The app ID never contains it.
- Exact dependency versions only, and commit the lockfile.
- After building a screen, take a screenshot and compare it with `docs/mockups/png`.

## Limits

- Work only in this folder. The one exception is the `.wims-signing` backup in the home folder.
- Touch only Docker objects whose names start with `wims`. Never prune.
- Check a port is free first. WIMS uses 7430 to 7449.
- GitHub: only this repository, no force-push, main stays green.
- No paid services. Use an AI key only if the owner put it in `.env`.
- The repository is public: no secrets, `.env`, keys, databases, real photos, local paths, owner name or email.
- Never skip, delete or weaken a test to make it pass. List every unfinished thing in `STATUS.md`.
- Never ask questions: choose, record the decision in `STATUS.md`, go on.
- Update `STATUS.md` in the same commit as each finished task.
