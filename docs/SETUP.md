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

Make the admin account first, at `http://<server's home address>:7430`. Then send the proxy to port 7430, and set `WIMS_TRUST_PROXY` in `.env` to the proxy's address or network, such as `192.168.1.5` or `172.16.0.0/12`, and nothing wider. WIMS slows down password guessing by address. Without this setting, all visitors look like one. The proxy must put the visitor's address in `X-Forwarded-For`, pass on the `Host` header, and allow large uploads for restoring backups. Set `WIMS_BIND=127.0.0.1` if the proxy runs directly on the same computer, not in Docker.

#### Nginx Proxy Manager

1. Tell WIMS about the proxy.

   **If it runs in Docker on the same server,** set in `.env`:

   ```sh
   WIMS_TRUST_PROXY=172.16.0.0/12
   ```

   Then make a file `compose.override.yml` next to `compose.yml`. It closes port 7430, so that WIMS is only reached through the proxy:

   ```yaml
   services:
     server:
       ports: !override []
       networks: [proxy]
   networks:
     proxy:
       external: true
       name: npm_default
   ```

   Replace `npm_default` with the name of the proxy's network, which `docker network ls` shows. `docker network inspect` shows its addresses. If they don't start with 172.16 to 172.31, use its subnet for `WIMS_TRUST_PROXY`.

   **If it runs on another machine,** set `WIMS_TRUST_PROXY` to that machine's address. You don't need the extra file.

2. Run `docker compose up -d` again.
3. In Nginx Proxy Manager, add a proxy host:

   | Setting               | Value                                                                                              |
   | --------------------- | -------------------------------------------------------------------------------------------------- |
   | Domain                | Your name, such as `wims.example.com`                                                              |
   | Scheme                | `http`                                                                                             |
   | Forward to            | `wims`, port `7430`. If the proxy is on another machine: the WIMS server's home address, port 7430 |
   | Cache Assets          | Off                                                                                                |
   | Block Common Exploits | Off. It looks for certain words, and can block harmless requests                                   |
   | Access List           | Publicly Accessible. A password in the proxy would stop the phone app                              |
   | SSL                   | A Let's Encrypt certificate, with Force SSL on                                                     |

4. Under Advanced, add these lines, because AI suggestions can take longer than the usual 90 seconds:

   ```nginx
   proxy_read_timeout 300s;
   proxy_send_timeout 300s;
   ```

Use `https://wims.example.com` as the public address in WIMS. A backup of more than 2,000 MB is too large to restore through this proxy; use the command in [BACKUP.md](BACKUP.md) instead.

## 3. Tell WIMS its addresses, and connect the phones

1. In the web app, open **Server settings**, fill in the home address, the public address, or both, and select **Test**. Both must lead to this server.
2. Select **Code for phones**. On each phone, open the app and scan it.
3. Invite people under **Workspace and members**.

**Android:** open the [latest release](https://github.com/mansoor/wims/releases/latest) on the phone, download the `.apk` file and open it. Android asks once to allow this. Check the download with `SHA256SUMS.txt` if you like.

**iPhone:** use the web app in Safari: open the address, then Share, then **Add to Home Screen**. The iPhone app needs an Apple membership first; see [IPHONE.md](IPHONE.md).

## 4. Give a separate property its own owner

A flat, an office or a grandparent's house can have its own workspace on the same server, with its own owner and members. Being in one workspace gives no access to another.

The person who will run the property does this. They need an account first, so invite them to one of your workspaces if they have none.

1. Open the workspace switcher at the top and choose **Add a workspace**. They become its owner.
2. Under **Workspace and members**, choose **Invite someone**, tick the property and pick a role. The link works once, for 7 days.

| Role   | What they can do                                                                                                |
| ------ | --------------------------------------------------------------------------------------------------------------- |
| Owner  | Everything, including inviting and removing people, other owners too, changing roles and deleting the workspace |
| Member | Add, move, lend and send things                                                                                 |
| Viewer | Search and look                                                                                                 |

**If you already made the workspace,** change their role to owner under **Workspace and members**. Then you can choose a smaller role for yourself, or leave.

**If its things are recorded in another workspace,** you need to be an owner or member of both. Rooms can't be sent, so add them in the new workspace first. Then open a bin, a storage unit or an item, choose **Send to another property**, and pick **Already there**. Everything inside goes with it, and items keep their photos, notes and history. The page shows who will see them afterwards.

Good to know:

- Give each property two owners. If the only one can't be reached, nobody else can manage its members.
- Any owner can invite people who are new to the server, and everyone shares its disk space and monthly AI photo limit.
- The server's admin doesn't see other people's workspaces in the app. But backups hold everything, and an admin can make them and give anyone a new password.
- Roles are for a whole workspace. A single room can't have its own owner; mark it as private to choose which members see it.

## 5. Keep the accounts safe

WIMS knows where your valuables are, so protect the accounts that can see them.

**Turn on two-step sign-in,** at least for the server admin and every owner. After the password, WIMS then asks for a code from an authenticator app on the phone.

1. Open **Your account** and choose **Turn on** under **Two-step sign-in**.
2. Scan the picture with the authenticator app, or copy the key into it, and type the code it shows.
3. Save the recovery codes somewhere other than that phone. Each one works once in place of a code.

It also protects sign-ins through a family sign-in server, and a password reset doesn't switch it off. "Forgot password" asks for a code too, before the password changes, so someone who can read your email can't reset it. The server's clock must be right, or no code will fit.

**If a member forgot their password,** an owner can give them a new one under **Workspace and members**, with **New password**. The member must then choose their own at the next sign-in, unless you untick that.

- This works only if you own every workspace the member belongs to, and they don't run the server. Otherwise the server admin does it under **Server settings**.
- The member is signed out everywhere and gets a message that you did it. Two-step sign-in stays on.
- Whoever sets a password can sign in with it until it is changed, and would then see places the member marked as private. Two-step sign-in prevents that.

**If someone lost their phone and the recovery codes,** the server admin turns two-step sign-in off for them under **Server settings**. Be sure it is really them who asks.

## 6. Things to set once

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
| Nginx Proxy Manager says "502 Bad Gateway"   | WIMS isn't on the proxy's network. Check the name in `compose.override.yml`                       |
| The browser warns about the certificate      | `docker compose -f compose.yml -f compose.https.yml logs https` shows what Let's Encrypt answered |
| The iPhone app doesn't find the home address | Settings, Privacy & Security, Local Network: turn WIMS on                                         |
| The admin forgot the password                | `docker compose exec server node dist/cli.js reset-password you@example.com`                      |
| The admin lost the phone and recovery codes  | `docker compose exec server node dist/cli.js two-step-off you@example.com`                        |
| "That code isn't right", every time          | The server's clock is wrong. `docker compose exec server date` must show the right time           |
| Nobody is admin any more                     | `docker compose exec server node dist/cli.js make-admin you@example.com`                          |
