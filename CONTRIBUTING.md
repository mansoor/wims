# Contributing

Bug reports and small, focused pull requests are welcome. For anything larger, open an issue first.

## Start

You need [Docker](https://docs.docker.com/get-started/get-docker/), [Node.js 26](https://nodejs.org) and [pnpm](https://pnpm.io) (`npm install --global pnpm@12.31.0`).

```sh
git clone https://github.com/mansoor/wims.git
cd wims
pnpm install
pnpm dev
pnpm sample
```

The web app is at `http://localhost:7431`, and the mail catcher at `http://localhost:7433`. The sample accounts are `maya@example.com`, `sam@example.com`, `priya@example.com` and `kid@example.com`. Their password is `WIMS_SAMPLE_PASSWORD` in your own `.env`.

| Command            | What it does                                      |
| ------------------ | ------------------------------------------------- |
| `pnpm check`       | Types, lint and formatting                        |
| `pnpm test`        | Unit, API and phone component tests               |
| `pnpm test:docker` | Everything, with browser tests, in Docker         |
| `pnpm trace`       | Rebuilds the list of requirements and their tests |
| `pnpm secrets`     | Looks for secrets and personal details            |

**The phone app** needs its own build: `npx expo prebuild` in `apps/mobile`, then Android Studio or Xcode. `node scripts/phone-web.mjs` builds it as a web page, which is enough for most screens. Every push to main also makes a test `.apk`, under Actions.

## Rules of the code

- Read `docs/ARCHITECTURE.md` first. Every change is a command, and every read is a query, in `packages/core`. Each new one needs an entry in the access test.
- Put the requirement's ID in the test's title, such as `MOV-3`.
- All text people see goes through `t('…')`, in short, plain sentences.
- Colors and sizes come from `packages/core/src/tokens.ts`.
- Add exact versions of packages only, and as few as possible.
- Never weaken a test to make it pass.

## Pull requests

Run `pnpm check` and `pnpm test`. Say what changes for the people who use WIMS, and add a picture if a screen changes. By contributing, you agree that your work is under the MIT license.
