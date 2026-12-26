# WIMS mockups

Open any `.dc.html` file in a browser. They are interactive and link to each other; start with `Main.dc.html`. Finished pictures of each screen are in `png/`.

These files are a visual reference. Do not copy their markup, or `support.js`, into the app. The people, items and drawn "photos" are sample content.

## Screens

| Picture | File | Shows | Main requirements |
| --- | --- | --- | --- |
| 01, 01b | Main | Find screen and workspace switcher | WS-2, WS-5, FND-1, FND-2 |
| 02, 02b, 02c | Directions | Step-by-step directions | FND-3 to FND-5, AUD-4 |
| 03 | Missing | "Not here", with who looked last | AUD-1 to AUD-3, AUD-10 |
| 04 | Scan | Room scan review | SCN-4, SCN-5, LOC-1, LOC-2 |
| 05 | AddItem | Add one item | ITM-1 to ITM-3, ITM-5 |
| 05a | BulkPhoto | Photograph a whole shelf | BLK-1, BLK-2 |
| 05b, 05d | BulkReview | Review what AI found, then the result | BLK-3 to BLK-11, BLK-15 |
| 05c | BulkFix | Fix one suggestion | BLK-6, BLK-8 |
| 06 | Transfer | Send to another property | MOV-2 to MOV-8, MOV-12 |
| 07, 07b | Loans | Lent and borrowed | LON-1 to LON-6 |
| 08 | WebItem | Web: directions and lookup history | WEB-2, AUD-6 |
| 09 | WebPlaces | Web: places and photo map | WEB-2, LOC-4 |
| 10 | WebItems | Web: item table with bulk actions | WEB-3 |
| 11 | WebSettings | Web: addresses, AI, email, backups | WEB-4, NET-1, AI-1 to AI-7 |

## Screens without a mockup

Design these in the same style: first server setup, server address entry, sign-in, accept invitation, forgot password, one-time reset code, change password, account and signed-in devices, delete account, members and roles, create and edit a workspace, browse and edit places, guided room recording, draw a missed item, split and merge, lend and borrow forms, arriving transfers, Unsorted, activity, QR label printing, and the web versions of loans, transfers and activity. Also design the empty, loading, offline and error states.

## Style

| Token | Value | Use |
| --- | --- | --- |
| Background | `#F3F6F4` | App background |
| Surface | `#FFFFFF` | Cards, sheets, inputs |
| Ink | `#14211C` | Text, web side menu, dark panels |
| Muted | `#55645D` | Secondary text |
| Line | `#D5DDD8` | Card borders (`#E6ECE8` between rows, `#9AA9A1` on inputs) |
| Primary | `#0E5A48` | Main buttons, links, selected states |
| Tint | `#E4ECE8` | Quiet buttons and icon tiles |
| Highlight | `#FFC12E` | "Look here": outlines on photos, numbers, the current step |
| Alert | `#A63A12` | Overdue, missing, needs checking |

- Fonts: Hanken Grotesk for text, JetBrains Mono for place codes such as `BIN-007`. Bundle both with the apps.
- Corners: 16 to 18 px on cards and photos, 12 to 14 px on buttons and inputs.
- Buttons are at least 44 px high, and main phone buttons 52 px.
- Use the highlight color only to show where to look, always with a dark edge so it shows on any photo.
- Status is always written in words, never shown by color alone.
