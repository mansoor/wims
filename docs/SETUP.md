# Setting up WIMS at home

You need a computer that stays on, with [Docker](https://docs.docker.com/get-started/get-docker/). A small one is enough: any 64-bit Intel or AMD computer, or a Raspberry Pi 4 or 5 with a 64-bit system. Plan about 1 GB of memory, and disk space for your photos.

Setting up takes three parts: start the server, give it an HTTPS address, and connect the phones.

## 1. Start the server

Make a folder, and put two files from this repository in it: [`compose.yml`](../compose.yml) and [`.env.example`](../.env.example), renamed to `.env`. Then, in that folder:

```sh
docker compose up -d
```

Open `http://localhost:7430` on the same computer. The first page makes the admin account.

> **Do this first, before anyone else can reach the server.** Whoever opens a new server first becomes its admin. After that, the page is closed for good.

Everything WIMS stores is in one Docker volume, `wims-data`.

## 2. Give it an HTTPS address

Phones only connect over HTTPS, so that nobody on the same network can read passwords or photos. Pick one of these.

|                                  | Works at home | Works away                                           | You need                                           |
| -------------------------------- | ------------- | ---------------------------------------------------- | -------------------------------------------------- |
| **A. Private network** (easiest) | Yes           | Yes                                                  | A free private network account                     |
| **B. Public address**            | Yes           | Yes                                                  | A domain name, and two ports opened on your router |
| **C. Home only**                 | Yes           | No, but the app works offline and catches up at home | A domain name                                      |

### A. Private network

The example uses [Tailscale](https://tailscale.com/kb/1312/serve). Nothing is open to the internet, and only your own devices can reach the server.

1. Install Tailscale on the server and on every phone and computer of the family, and sign in to the same network.
2. In Tailscale's admin page, under DNS, turn on MagicDNS and HTTPS certificates.
3. In `.env`, set these two lines, and run `docker compose up -d` again:

   ```sh
   WIMS_BIND=127.0.0.1
   WIMS_TRUST_PROXY=uniquelocal
   ```

4. On the server, run `tailscale serve --bg 7430`. It shows the address, such as `https://server.your-network.ts.net`.

Use that address as the home address in WIMS. The phones need Tailscale to stay on.

### B. Public address

The add-on file [`compose.https.yml`](../compose.https.yml) puts a small web server (Traefik) in front of WIMS. It gets a free certificate from Let's Encrypt and renews it by itself.

1. In your domain's DNS settings, point a name such as `wims.example.com` to your home's internet address. If that address changes now and then, use your router's or DNS company's dynamic DNS.
2. On your router, forward ports 80 and 443 to the server.
3. Put `compose.https.yml` next to `compose.yml`, and set in `.env`:

   ```sh
   WIMS_DOMAIN=wims.example.com
   ```

4. Start both:

   ```sh
   docker compose -f compose.yml -f compose.https.yml up -d
   ```

Use `https://wims.example.com` as the public address in WIMS. If it doesn't open while you're at home, your router can't send you back to yourself: add the name with the server's home address to your router's DNS, or turn on "NAT loopback".

With this add-on, port 7430 is closed, and only HTTPS works.

### C. Home only

Nothing is open to the internet, but the certificate is a normal one, so every phone accepts it. To get it, Let's Encrypt checks a record in your domain's DNS instead of visiting your server.

1. In your domain's DNS settings, point `wims.example.com` to the server's address **at home**, such as `192.168.1.20`. Give the server a fixed address in your router. Some routers refuse names that lead to home addresses ("DNS rebinding protection"); add an exception for this name.
2. Find your DNS company in [this list](https://go-acme.github.io/lego/dns/). It shows a short code, and the names of the keys it needs. Make a key that may only change this one domain.
3. Set in `.env`, for example for Cloudflare:

   ```sh
   WIMS_DOMAIN=wims.example.com
   WIMS_CERT_CHECK=dnschallenge.provider=cloudflare
   ```

4. Put the key in a second file named `.env.dns`, for example `CF_DNS_API_TOKEN=…`. Only the web server sees it, not WIMS.
5. Start both files, as in step 4 above.

Use `https://wims.example.com` as the home address in WIMS, and leave the public address empty.

A certificate you make yourself does not work: Android apps refuse those.

### If you already have an HTTPS proxy

Send it to port 7430, and set `WIMS_TRUST_PROXY` in `.env` to the proxy's address or network, such as `192.168.1.5` or `172.16.0.0/12`. WIMS slows down password guessing by address. Without this setting, all visitors look like one. The proxy must replace any `X-Forwarded-For` header that visitors send, and allow large uploads for restoring backups. Set `WIMS_BIND=127.0.0.1` if the proxy runs on the same computer.

## 3. Tell WIMS its addresses, and connect the phones

1. In the web app, open **Server settings**, fill in the home address, the public address, or both, and select **Test**. Both must lead to this server.
2. Select **Code for phones**. On each phone, open the app and scan it.
3. Invite people under **Workspace and members**.

**Android:** open the [latest release](https://github.com/mansoor/wims/releases/latest) on the phone, download the `.apk` file and open it. Android asks once to allow this. Check the download with `SHA256SUMS.txt` if you like.

**iPhone:** use the web app in Safari: open the address, then Share, then **Add to Home Screen**. The iPhone app needs an Apple membership first; see [IPHONE.md](IPHONE.md).

## 4. Things to set once

- **Backups.** WIMS makes one every night, on the same disk. Copy them to another place. See [BACKUP.md](BACKUP.md).
- **Time zone.** Set `TZ` in `.env`, for example `TZ=Europe/Paris`.
- **Email**, if you want invitations and password resets sent. Without it, you hand people a link or a code yourself.
- **AI for photos**, if you want names suggested. It is off until you choose a service and enter your own key. The service may charge you. Everything works without it.

## All settings in `.env`

`.env.example` lists them with an explanation. Addresses, email and AI can also be changed in the web app at any time.

## When something doesn't work

| What you see                                 | What to do                                                                                        |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| The page doesn't open                        | `docker compose ps` must say "healthy". `docker compose logs server` says why if not              |
| "Port is already allocated"                  | Set another `WIMS_HOST_PORT` in `.env`                                                            |
| The browser warns about the certificate      | `docker compose -f compose.yml -f compose.https.yml logs https` shows what Let's Encrypt answered |
| The iPhone app doesn't find the home address | Settings, Privacy & Security, Local Network: turn WIMS on                                         |
| The admin forgot the password                | `docker compose exec server node dist/cli.js reset-password you@example.com`                      |
| Nobody is admin any more                     | `docker compose exec server node dist/cli.js make-admin you@example.com`                          |
