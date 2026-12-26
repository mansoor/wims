# Security

## Report a problem

Please don't open a public issue. On GitHub, use **Security**, **Report a vulnerability** in this repository. If that button is missing, open an issue that only says you found a problem, without details, and you will be told where to send them. Say what you did, what happened, and which version. You get an answer as soon as possible, but this is a hobby project without a promised time.

Only the newest version gets fixes.

## What WIMS protects, and how

`docs/ARCHITECTURE.md` lists the risks and answers in full. In short:

- One shared check guards every read and change, and tests try every route as a stranger, a viewer, a member and an owner.
- Passwords are hashed. Guessing is slowed down. New passwords are compared with leaked ones; only the first five characters of a hash leave the server, and `WIMS_CHECK_LEAKED_PASSWORDS=0` turns that off.
- Phones check that an address leads to your own server before they send anything private.
- Location data is removed from photos on the phone, and again on the server.
- No usage data is sent to anyone.

## What you need to do

- Make the admin account before the server can be reached from outside.
- Use HTTPS, and set `WIMS_TRUST_PROXY` to your proxy only.
- Keep backups safe. They hold everything, including the server's keys.
- Install updates of WIMS, Docker and the computer.

## Check a download

`SHA256SUMS.txt` is attached to each release. The Android app is always signed with the certificate that has this SHA-256 fingerprint:

```
63:E2:DE:6C:F9:73:9F:05:EA:F2:9E:64:C5:41:50:CB:6C:92:E7:E6:01:2C:8D:B4:CC:F3:60:55:4B:A3:79:34
```

Android refuses an update that is signed with another key.
