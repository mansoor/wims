# WIMS: Where Is My Stuff

Your family's own app that remembers where things are. Look up the drill, and it shows you the rack, the shelf and the bin, with photos. It runs on a computer at home, and nobody else sees your data.

<p>
  <img src="docs/screenshots/phone/01-find.png" width="24%" alt="The phone app asks: What are you looking for?">
  <img src="docs/screenshots/phone/02-directions-rack.png" width="24%" alt="Directions to a cordless drill, with the rack outlined on a photo of the garage">
  <img src="docs/screenshots/phone/05b-review-found-items.png" width="24%" alt="Seven items found on one photo of a cabinet, ready to review">
  <img src="docs/screenshots/phone/07-loans-lent.png" width="24%" alt="Things that are lent out, one of them overdue">
</p>

## What it does

- **Finds things** in a few seconds, even with typing mistakes, with words and photos that lead to the right shelf and bin.
- **Adds a whole shelf from one photo.** AI can suggest the names if you turn it on; without it, you draw boxes and type.
- **Knows who had it last.** Say you took it, that it isn't there, or ask the last person with one tap.
- **Keeps track of loans**, both ways, with reminders.
- **Covers several homes.** Send bins from one to another and see what's on the way.
- **Works without a connection** on the phone, and catches up later.
- **Prints labels** with a square code; scan a bin to see what's inside.
- **Stays private.** Invitations only, private places, roles, nightly backups, and no usage data.

![Directions and history of an item in the web app](docs/screenshots/web/08-web-directions-history.png)

More pictures are in [`docs/screenshots`](docs/screenshots).

## Get it

You need a computer that stays on, with Docker.

1. Put [`compose.yml`](compose.yml) and [`.env.example`](.env.example), renamed to `.env`, in a folder, and run:

   ```sh
   docker compose up -d
   ```

2. Open `http://localhost:7430` on that computer and make the admin account.
3. Follow the **[setup guide](docs/SETUP.md)** to add an HTTPS address, which phones need.
4. **Android:** install the `.apk` from the [latest release](https://github.com/mansoor/wims/releases/latest). **iPhone:** use the web app in Safari; the app itself waits for an [Apple membership](docs/IPHONE.md).

|                                 |                                   |
| ------------------------------- | --------------------------------- |
| [Setup guide](docs/SETUP.md)    | HTTPS, addresses, phones          |
| [Backups](docs/BACKUP.md)       | Make, copy and restore them       |
| [Updates](docs/UPDATE.md)       | Install a new version, or go back |
| [Security](SECURITY.md)         | What is protected, and how        |
| [iPhone app](docs/IPHONE.md)    | Steps for TestFlight              |
| [Contributing](CONTRIBUTING.md) | Work on the code                  |

## Try it with sample data

With [Docker](https://docs.docker.com/get-started/get-docker/), [Node.js 26](https://nodejs.org) and pnpm (`npm install --global pnpm@12.31.0`):

```sh
git clone https://github.com/mansoor/wims.git
cd wims
pnpm install
pnpm dev
pnpm sample
```

Open `http://localhost:7431` and sign in as `maya@example.com`. The password was made on your computer; it's `WIMS_SAMPLE_PASSWORD` in the file `.env`.

| Command               | What it does                                   |
| --------------------- | ---------------------------------------------- |
| `pnpm dev`            | Starts everything for development, live reload |
| `pnpm dev:stop`       | Stops it                                       |
| `pnpm sample`         | Loads a made-up family                         |
| `pnpm test:docker`    | Runs every test in Docker                      |
| `pnpm backup`         | Saves a backup in `backups`                    |
| `pnpm restore <file>` | Restores one                                   |

## How it's built

TypeScript throughout: a Fastify server with SQLite in one container, a React web app, and an Expo phone app. The rules live once, in `packages/core`, and run on both the server and the phone. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), and [`docs/TRACEABILITY.md`](docs/TRACEABILITY.md) for every requirement with its tests.

## License

[MIT](LICENSE)
