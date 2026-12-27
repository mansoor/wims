# WIMS requirements

Dec 25, 2026

## Summary

WIMS, short for Where Is My Stuff, records where everything is stored across a person’s properties, such as a main house, an office and a vacation home. It then leads anyone with access to an item in words and pictures. It has a phone app for iOS and Android, a web app for computers, and a small Node.js backend that serves both.

It is an open-source app under the MIT license, built for one family on a home server. Anyone else can run their own copy. Each family hosts its own server and data; there is no central WIMS service. The server owner chooses the AI provider, or turns AI off.

Six design decisions shape the rest of this document:

1. **Each property is a workspace.** Users switch between workspaces, share each one with different people, and transfer items from one to another.
2. **Locations are a tree of places, not a dotted text name.** Each place has a permanent ID, a friendly name and a short code. Renaming or moving a place never breaks the link to its items.
3. **Boxes and bins are places that can move.** Moving a box to another shelf, or another property, moves everything in it with one action.
4. **AI suggests and people confirm.** The app proposes location names and item details, and nothing is saved until the user accepts it.
5. **Directions come from saved data.** The app builds them from confirmed names, positions and photos, so they are repeatable and work offline.
6. **A loan does not erase the storage place.** A lent item shows who has it and where it goes when it comes back.

## Scope

Version 1 covers the full loop: scan the house, store items, find them, and track loans.

| Area | In version 1 | Not in version 1 |
| --- | --- | --- |
| Workspaces | Several properties per user, quick switching, transfers between them | Office staff roles, departments or asset depreciation |
| Property scan | Guided video and photos, room by room, on any supported phone | 3D floor plan, live augmented-reality arrows |
| Locations | Auto-naming, renaming, nesting, moving, printable QR labels | Smart-home or Bluetooth tag tracking |
| Items | One photo of a shelf to add many items, single photos, AI identification with review, quantity, tags, notes | Barcode price lookup, insurance valuation, selling |
| Finding | Text search in one or all workspaces, word directions, step-by-step photos | Voice assistants, search by photo |
| Loans | Lent and borrowed items, due dates, reminders, history | Payments, or loans linked between two users’ accounts |
| People | Shared workspaces with roles | Public profiles or social features |
| Platforms | iOS and Android phones, and a web app for computers | Tablet layouts, room scanning from a browser |

### Who uses it

| Role | Typical person | Can do |
| --- | --- | --- |
| Owner | The person who sets up the workspace | Everything, including deleting the workspace and managing roles |
| Member | Partner, parent, older child | Scan, and add, edit, move, lend and find items |
| Viewer | Young child, visiting relative | Search and view directions only |

Roles are set per workspace. The same person can own the house, be a member at the office and only view the vacation home. A borrower or lender does not need an account.

The first account on a server is also its **server admin**, who manages accounts, AI, email and backups. This right is separate from workspace roles and does not reveal workspaces the admin has not joined, although whoever runs the server can reach its database and files.

## Location tracking

The recommended model keeps the readable path of a name like `Garage-1.Storage-1.Rack-1`, but stores it as linked places instead of one text string.

![Every item sits in one place, inside one workspace](images/location-tree.png)

Primary house\
Office\
Vacation home\
Garage · GAR · Room: found by the scan\
Metal rack 1 · GAR-R1 · Unit: rack, cabinet, closet, dresser\
Shelf 2 · GAR-R1-S2 · Section: shelf, drawer or door\
Camping bin · BIN-014 · Container: moves with its contents\
Four-person tent · Item: can sit at any level above

The app shows this example as **Primary house › Garage › Metal rack 1 › Shelf 2 › Camping bin**. Levels are optional, so a lamp can sit directly in a room and a bin can hold a smaller box.

### Why not a dotted name

| Situation | Dotted name | Linked places |
| --- | --- | --- |
| Rename “Storage-1” to “Tool cabinet” | Every item below it must be rewritten | One record changes, and every path updates |
| Move a bin from garage to attic | Each item is edited by hand | One move, and all contents follow |
| Two racks look alike | Only the number tells them apart | Photo, position and nearby landmark tell them apart |
| Sticker on the box | Wrong after the first move | QR code points to a permanent ID, so it stays right |
| Item is lent out | No natural place for it | Home place is kept, and current holder is shown |

### What each place stores

- **Permanent ID**, never shown and never reused.
- **Friendly name**, suggested by the app and editable at any time.
- **Short code**, such as `GAR-R1-S2`, for labels and quick typing. Fixed places take their parent’s code; containers get their own, such as `BIN-014`, because they move.
- **Type**: floor or area, room, unit, section, or container.
- **Photo and outline**: a marked region on the parent’s photo, which drives the visual directions.
- **Position words**: wall or side, order from the door, height, and a nearby landmark, such as “left of the water heater”.

### Auto-naming rules

1. Rooms take their recognized type: “Garage”, “Kitchen”, “Bedroom 2”.
2. Units take a descriptive type plus a number, counted clockwise from the main door: “Metal rack 1”, “White cabinet 1”.
3. Shelves and drawers count from the top down, so Shelf 1 is always the highest.
4. Containers take their label text if the photo shows one, otherwise color and type: “Blue bin 3”.
5. A new scan never overwrites a name a person has edited.
6. Two places under the same parent cannot share a name; the app adds the next free number.

## Functional requirements

“Must” items make up version 1. “Should” items follow if time allows, and “Later” items are planned but not committed.

### Server setup

| ID | Requirement | Priority |
| --- | --- | --- |
| SRV-1 | The server installs with Docker Compose from one example file and one settings file. | Must |
| SRV-2 | On first start, a setup page creates the server admin account. | Must |
| SRV-3 | On first launch, the phone app asks for a server address or scans a QR code that contains the home and public addresses. | Must |
| SRV-4 | Accounts are by invitation only. The server admin can open sign-up if wanted. | Must |
| SRV-5 | Email is optional and uses any standard mail (SMTP) account. | Must |
| SRV-6 | One command backs up the database and photos, and one restores them. | Must |
| SRV-7 | Updates change the database automatically. The app says clearly when the app and server versions do not match. | Must |
| SRV-8 | WIMS sends no usage data to its developers. | Must |
| SRV-9 | Ready-made server images cover Intel/AMD and ARM machines, including a Raspberry Pi. | Should |
| SRV-10 | One phone can connect to more than one WIMS server. | Later |

### Server addresses

A server can have a home address, a public address, or both. An example pair is `https://wims.home.example.com` and `https://wims.example.com`.

| ID | Requirement | Priority |
| --- | --- | --- |
| NET-1 | The server admin can set and change the home and public addresses without rebuilding the server or the app. | Must |
| NET-2 | The app tries the home address first and switches to the public one when away. It switches back at home, without a new sign-in. | Must |
| NET-3 | After an address change, phones that can still connect receive the new address automatically. Any user can also edit it by hand in the app. | Must |
| NET-4 | The app checks that both addresses lead to the same server before it sends sign-in details or data. | Must |
| NET-5 | Both addresses use HTTPS. The setup guide shows how to get a certificate for a home-only address. | Must |
| NET-6 | Invitation and password reset links use the public address if there is one, otherwise the home address. | Must |
| NET-7 | QR labels on bins hold only a permanent ID, so they still work after an address or app name change. | Must |
| NET-8 | If only a home address is set, the app works offline when away and syncs on return. | Must |
| NET-9 | The app explains why it needs iPhone’s local network permission, and says how to turn it on if refused. | Must |

### AI settings

| ID | Requirement | Priority |
| --- | --- | --- |
| AI-1 | The server admin chooses the provider: Anthropic, Google, OpenAI, any OpenAI-compatible address, or none. | Must |
| AI-2 | The admin sets the model name, key and, where needed, the address. Changing them needs no app update. | Must |
| AI-3 | A Test button sends a sample photo and reports whether the model can read images and return usable results. | Must |
| AI-4 | With AI off, every feature works through manual entry. | Must |
| AI-5 | Keys are stored encrypted on the server and never sent to phones. | Must |
| AI-6 | Before the first AI use, the app names the provider that will receive photos and asks the user to agree. | Must |
| AI-7 | The admin can set a monthly request limit for the server. | Must |
| AI-8 | Room scans and item photos can use different models, to balance quality and cost. | Should |

### Workspaces

| ID | Requirement | Priority |
| --- | --- | --- |
| WS-1 | A user can create several workspaces, each with a name, type (house, office, vacation home, storage unit, other), and optional address and cover photo. | Must |
| WS-2 | A switcher at the top of every main screen shows the current workspace and changes it in two taps. Locations, items, loans and members all follow the switch. | Must |
| WS-3 | The app reopens in the last used workspace. | Must |
| WS-4 | Each workspace has its own members and roles. Access to one gives no access to another. | Must |
| WS-5 | Search and loan lists have an “All workspaces” option, and each result names its workspace. | Must |
| WS-6 | The owner can delete a workspace after a warning that lists its item count, open loans and incoming transfers. It can be restored for 30 days. | Must |
| WS-7 | Each workspace can have a color and icon, so users can tell at a glance where they are. | Should |
| WS-8 | With permission, the app suggests switching when the phone is at another property. | Later |

### Moves and transfers

| ID | Requirement | Priority |
| --- | --- | --- |
| MOV-1 | A user can move one item, several selected items, or a whole container to another place in the same workspace. | Must |
| MOV-2 | A user can transfer items, containers or storage units to another workspace if they are an owner or member of both. | Must |
| MOV-3 | The user picks the destination place, or leaves the item in the destination’s “Unsorted” list to place later. | Must |
| MOV-4 | A transfer is either “Already there”, which completes at once, or “In transit”, which completes when someone confirms arrival. | Must |
| MOV-5 | Transferring a container or unit takes everything inside it. | Must |
| MOV-6 | Photos, notes, tags, history and loan records travel with the item. | Must |
| MOV-7 | For items with a quantity, the user can send part of it, such as 4 of 10 towels. The app then keeps one record at each place. | Must |
| MOV-8 | Before confirming, the app shows who will lose or gain sight of the item because the members differ. | Must |
| MOV-9 | An in-transit transfer can be canceled, which returns the item to its old place. | Must |
| MOV-10 | Every move is recorded with who, when, from and to. | Must |
| MOV-11 | Items can be grouped into a packing list for a trip, then ticked off on arrival. | Should |
| MOV-12 | A transfer can be marked temporary, with a reminder to bring the item back. | Should |

### Property scan

| ID | Requirement | Priority |
| --- | --- | --- |
| SCN-1 | The app guides the user through recording one room at a time, with on-screen prompts to pan slowly and open doors and drawers. | Must |
| SCN-2 | The user can use still photos instead of video for any room. | Must |
| SCN-3 | The phone picks clear still frames from the video and uploads only those. | Must |
| SCN-4 | The app detects the room type, storage units and visible shelves or drawers, and outlines each on a photo. | Must |
| SCN-5 | A review screen lists every suggested place. The user can accept, rename, merge duplicates, delete, or draw a missed one. | Must |
| SCN-6 | If AI is off, unavailable or wrong, the user can add every place by hand with a photo. | Must |
| SCN-7 | A scan can be paused and resumed. Finished rooms are saved. | Must |
| SCN-8 | Rescanning a room matches known places first and shows only additions and changes for approval. | Should |
| SCN-9 | The user chooses whether to keep the full video. The default is to delete it from the app once review is done. | Must |
| SCN-10 | Supported LiDAR iPhones can create a 3D room map for stronger directions. | Later |

### Locations

| ID | Requirement | Priority |
| --- | --- | --- |
| LOC-1 | The app names every detected place using the auto-naming rules. | Must |
| LOC-2 | Owners and members can rename any place. The new name appears in all paths and directions at once. | Must |
| LOC-3 | Places can be nested up to 8 levels, and moved under another parent. A place cannot be moved inside itself. | Must |
| LOC-4 | Users can browse the tree by list or by tapping outlined regions on photos. | Must |
| LOC-5 | Deleting a place that holds items requires moving the contents first or sending them to “Unsorted”. | Must |
| LOC-6 | Moving a fixed place gives it a new short code. A container keeps its code unless the destination workspace already uses it. Printed QR labels always keep working. | Must |
| LOC-7 | The app creates printable QR labels. Scanning one opens the place and its contents for signed-in members only. | Should |
| LOC-8 | A place can be marked private, so only chosen members see it and its contents. | Should |

### Items

| ID | Requirement | Priority |
| --- | --- | --- |
| ITM-1 | The user takes or picks a photo, and the app suggests a name, category, color, brand if visible, and tags. | Must |
| ITM-2 | The user can edit every suggestion before saving, or skip AI and type the details. | Must |
| ITM-3 | The user chooses the place from recent places, search, the photo map, or a QR scan. | Must |
| ITM-4 | One photo of a rack, shelf or drawer can add many items at once, after a review. Details are under “Adding many items from one photo”. | Must |
| ITM-5 | Batch mode keeps the place fixed while the user photographs one item after another. | Must |
| ITM-6 | An item stores name, photos (up to 10), category, tags, quantity, notes, and optional serial number, purchase date and value. | Must |
| ITM-7 | An item can be saved without a place and appears in “Unsorted” until placed. | Must |
| ITM-8 | The app warns when a new item looks like an existing one in the workspace. | Should |
| ITM-9 | Deleted items can be restored for 30 days. | Must |
| ITM-10 | A workspace owner can export items and places as a CSV file with photos. | Should |

### Adding many items from one photo

Most items are added from the phone, so photographing a whole shelf is the main way to stock a place. AI finds the items, the user checks them on one review screen, and one tap adds them all.

| ID | Requirement | Priority |
| --- | --- | --- |
| BLK-1 | The Add button opens the camera in “Whole shelf” mode, with “One item” one tap away. | Must |
| BLK-2 | The user can photograph a whole rack or part of one, and take up to 10 photos in one session for wide or deep racks. | Must |
| BLK-3 | AI outlines each separate item it can see and suggests a name, category and quantity. Identical items are grouped, such as “3 spray paint cans”. | Must |
| BLK-4 | Nothing is saved until the user confirms it on the review screen. | Must |
| BLK-5 | The review screen shows the photo with numbered outlines above a matching list. Tapping an outline or its row highlights both. | Must |
| BLK-6 | Each suggestion can be ticked or unticked, renamed, given another quantity or category, or removed. | Must |
| BLK-7 | Unsure suggestions and possible duplicates appear first and start unticked, with the reason shown. | Must |
| BLK-8 | The user can draw around an item AI missed, split one suggestion into several, or merge several into one. | Must |
| BLK-9 | The user sets the place once for all items. If the photo covers several shelves, each item gets a suggested shelf that can be changed for one item or a group. | Must |
| BLK-10 | One button adds every ticked item and shows the count, such as “Add 6 items”. Each item keeps its own crop of the photo as its picture. | Must |
| BLK-11 | For a possible duplicate, the user can skip it, add to the existing quantity, or add it as a new item. | Must |
| BLK-12 | The same item seen in overlapping photos is suggested only once. | Must |
| BLK-13 | An unfinished review is saved as a draft. Photos taken offline wait and are identified once the phone reconnects. | Must |
| BLK-14 | With AI off, the user draws around items on the same photo and types their names. | Must |
| BLK-15 | The user can undo the whole group just after adding it. | Should |
| BLK-16 | A closed box or bin is suggested as a container, with an offer to photograph what is inside. | Should |
| BLK-17 | A new photo of a shelf already stocked shows only what looks added or gone. | Should |

### Finding an item

| ID | Requirement | Priority |
| --- | --- | --- |
| FND-1 | Search matches name, category, tags, notes and place names, and tolerates small typing errors. | Must |
| FND-2 | Results show the item photo, workspace, full path and status: in place, in use, missing, in transit, lent out or borrowed. | Must |
| FND-3 | The result gives word directions built from saved position words, such as “Garage, left of the water heater, Metal rack 1, second shelf from the top, Camping bin”. | Must |
| FND-4 | The result shows a photo for each step, from room to unit to shelf to container, with the target outlined. | Must |
| FND-5 | If a step has no photo, the app shows the words for it and offers to add one. | Must |
| FND-6 | For a lent item, the app shows who has it, since when, and when it is due back. | Must |
| FND-7 | “Found it” and “Not here” buttons confirm or question the location. “Not here” shows who looked for it last, when, and its past places, then lets the user move the item or mark it missing. | Must |
| FND-8 | Search understands everyday words, so “thing to hang pictures” can find a hammer. | Should |
| FND-9 | The user can search by photo or by voice. | Later |

### Audit trail for missing items

When an item is not where the app says, the app shows who looked for it last and when, because that person may have it. For example: “Sam looked for this on Tuesday at 4:10 PM and tapped Took it.”

| ID | Requirement | Priority |
| --- | --- | --- |
| AUD-1 | The app records who opened an item from a search or viewed its directions, and when. Only appearing in a list of results does not count. | Must |
| AUD-2 | When a user taps “Not here”, the app shows the last other person who looked for the item, with date and time. The current user’s own search is left out. | Must |
| AUD-3 | The same screen shows who last confirmed the item in place, who last moved it, and any open loan or transfer. | Must |
| AUD-4 | After viewing directions, the user can tap “Found it”, “Took it” or “Not here”. “Took it” marks the item as in use by that person until they tap “Put back”. | Must |
| AUD-5 | Search results show “In use by Sam since Tuesday” before anyone goes to look. | Must |
| AUD-6 | Each item has a history of lookups, finds, moves, loans and “Not here” reports, newest first. Containers show the same history for the whole bin. | Must |
| AUD-7 | Owners and members can see the history. Viewers cannot, but their own lookups are recorded. | Must |
| AUD-8 | History entries cannot be edited. They are kept for 12 months by default, and the server admin can change the period. | Must |
| AUD-9 | Lookups made offline keep their original time and sync later. The app says if its history may be out of date. | Must |
| AUD-10 | From the missing-item screen, the user can ask the last person “Do you have this?” The question appears in their app, with Yes and No replies. | Should |
| AUD-11 | When a missing item is found, everyone who reported it missing is told where it is. | Should |

A lookup shows interest, not proof that the person took the item, so the app says “looked for” unless they tapped “Took it”.

### Lending and borrowing

| ID | Requirement | Priority |
| --- | --- | --- |
| LON-1 | A user can mark an item as lent, recording the borrower, date, quantity, optional due date, condition photo and note. | Must |
| LON-2 | A user can add a borrowed item, recording the lender, date, optional due date, condition photo and where it is stored. | Must |
| LON-3 | People are saved once per workspace with a name and optional phone and email, then reused. Phone contacts are read only if the user picks one. | Must |
| LON-4 | A Loans screen has “Lent” and “Borrowed” tabs, with overdue items first. | Must |
| LON-5 | Marking a lent item as returned asks for its condition and offers its previous place. | Must |
| LON-6 | Marking a borrowed item as given back removes it from the active inventory and keeps the loan record. | Must |
| LON-7 | The app reminds the user before the due date, on the day, and weekly while overdue. Reminders can be changed or turned off per loan. | Must |
| LON-8 | Loan history can be viewed by item and by person. | Must |
| LON-9 | Partial returns are supported, such as 2 of 6 chairs. | Should |
| LON-10 | The user can send the borrower a ready-written reminder through their own messaging or email app. | Should |
| LON-11 | A borrowed item cannot be lent on or transferred to another workspace without a warning that names its owner. | Must |

### Accounts and passwords

| ID | Requirement | Priority |
| --- | --- | --- |
| ACC-1 | An invited person creates an account with email and password. The address is verified if the server has email set up. | Must |
| ACC-2 | Passwords have at least 12 characters and are checked against known leaked passwords. | Must |
| ACC-3 | **Change password** (signed in): the user enters the current and new password. All other devices are signed out. | Must |
| ACC-4 | **Reset password while signed in**: a user who has forgotten the current password can request a reset link from Settings, or a one-time code from the server admin if email is not set up. | Must |
| ACC-5 | **Forgot password** (signed out): the user enters an email and receives a reset link. The screen shows the same message whether or not the account exists. Without email, the server admin issues a one-time code. A locked-out admin resets the password with a command on the server. | Must |
| ACC-6 | Reset links and codes work once and expire after 30 minutes. A completed reset signs out every device. For someone with two-step sign-in, the password changes only after a code from their authenticator app or a recovery code. | Must |
| ACC-7 | The app tells the user about any password or email change, and also by email if it is set up. | Must |
| ACC-8 | Repeated failed sign-ins and reset requests are slowed by account and by network address. | Must |
| ACC-9 | The user can see signed-in devices and sign out any of them. | Should |
| ACC-10 | The user can delete the account in the app. A sole owner must first hand over or delete each workspace. | Must |
| ACC-11 | The user can sign in through the family’s own OpenID Connect sign-in server. | Should |
| ACC-12 | The app can be locked with Face ID or fingerprint. | Should |
| ACC-13 | A user can turn on two-step sign-in: after the password, the server asks for a code from an authenticator app. Recovery codes work once each when the phone is lost. The server admin can turn it off for someone who is locked out. | Must |
| ACC-14 | A password that someone else set can be marked as temporary. The person must then choose their own before they get in. | Must |

### Members and notifications

| ID | Requirement | Priority |
| --- | --- | --- |
| MEM-1 | An owner can invite people to one or more workspaces by email or share link, with a role for each. Invitations expire after 7 days. | Must |
| MEM-2 | An owner can change roles and remove members. Removal takes effect on the member’s next connection and clears that workspace from their phone. | Must |
| MEM-3 | Every workspace always has at least one owner. | Must |
| MEM-4 | An activity list shows who added, moved, lent or deleted what. | Must |
| MEM-5 | Loan reminders are scheduled on each phone, so they need no push service. Invitations and arriving transfers appear inside the app. Each type can be turned off. | Must |
| MEM-6 | An owner can give a member a new password, if the member belongs to no workspace the owner doesn’t own and isn’t a server admin. The member is told. | Must |
| MEM-7 | Members can leave comments on an item or place, and name people who then get a message in the app. The writer or an owner can delete a comment. | Must |

### Web app

The web app is part of version 1 and is served by the same home server. The design is still mobile first: the phone leads for scanning and finding, and the web app suits work that is easier on a large screen.

| ID | Requirement | Priority |
| --- | --- | --- |
| WEB-1 | Members sign in at the server’s address with the same account and roles as on the phone. | Must |
| WEB-2 | The web app covers workspaces, search, directions, places, items, loans, transfers, item history and account settings. | Must |
| WEB-3 | Users can select many items in a table to move, tag or transfer them together. | Must |
| WEB-4 | The server admin manages addresses, AI, email, accounts and backups from the web app. | Must |
| WEB-5 | Room scanning stays on the phone. The web app can review and correct scan results. | Must |
| WEB-6 | Users can add items in the web app by uploading photos, with the same AI suggestions and review screen, including many items from one photo. | Must |
| WEB-7 | The web app needs a connection to the server; offline use is for phones only. | Must |
| WEB-8 | Pages adjust to narrow windows and remain usable in a phone browser. | Must |
| WEB-9 | QR labels can be laid out and printed on standard label sheets. | Should |

## Key flows and screens

### Find an item

![Three pictures lead from the room to the bin](images/find-result.png)

1\. Find the rack\
Water heater\
Door\
Garage, left of the\
water heater\
2\. Find the shelf · Shelf 1 · Shelf 2 · Shelf 3 · Shelf 4 · Metal rack 1, second shelf · from the top\
3\. Find the bin · Tools · Paint · Camping · Camping bin, on the right. · The tent is inside.

In the app, each picture is the user’s own photo with the target outlined. The same words appear under it and can be read aloud by the phone’s screen reader.

### Set up a property

1. Create a workspace and choose its type.
2. Pick a room and start the guided recording.
3. Review the suggested places, then fix names and outlines.
4. Repeat for other rooms now or later.
5. Print QR labels for bins, if wanted.

### Store an item

1. Tap the camera button and photograph the item.
2. Check the suggested name and details.
3. Choose the place, with recent places offered first.
4. Save, or save and photograph the next item into the same place.

### Store a whole shelf

1. Tap Add and choose the place, or scan its QR label.
2. Photograph the rack, or take several photos of its parts.
3. Look at the suggestions marked “Check” first, then skim the rest against the numbered photo.
4. Fix names or quantities, and draw around anything missed.
5. Tap “Add” to save every ticked item to its shelf.

### Send an item to another property

1. Open the item or bin and tap Move, then Another workspace.
2. Choose the workspace, and a place in it if known.
3. Choose “Already there” or “In transit”, check who will see it, and confirm.
4. On arrival, anyone who is a member of the destination taps Arrived and sets the final place.

### Main screens

The app has five tabs, with the workspace switcher above all of them.

| Tab | Contents |
| --- | --- |
| Find | Search box, recent items, missing items |
| Places | Location tree and photo map, scan button |
| Add | Camera for new items, batch mode |
| Loans | Lent, borrowed, overdue |
| More | Transfers, Unsorted list, activity, members, settings, account |

The web app uses a side menu instead: Find, Places, Items, Loans, Transfers, Activity, and Server settings for the server admin.

## Architecture

TypeScript is used throughout, so the phone app, web app and backend share types and validation rules in one repository.

![The family's data is stored on its own server](images/system-overview.png)

Family server (Docker Compose)\
WIMS phone app · React Native with Expo · iOS and Android · Guided room recording · Picks clear still frames · Local copy for offline search · Schedules loan reminders\
WIMS web app · React with Vite · Any current browser\
API · Node.js with Fastify\
Background worker · Same code, own process\
SQLite database file · Data, search, job queue\
Photo folder · Disk, or S3 if preferred\
Email account · Password resets, invites\
AI vision model · Cloud provider · or local model\
HTTPS\
Dashed boxes are optional and chosen by the server admin.

The whole server runs on one small home machine or rented server. Proposed minimum: 2 processor cores, 2 GB of memory and enough disk for photos. Running an AI model locally needs a much stronger machine.

| Part | Recommendation | Why |
| --- | --- | --- |
| Mobile app | React Native with Expo | One codebase for both platforms, with camera support included |
| Web app | React with Vite, served by the backend | Same language and React skills as the phone app, and no second server to run |
| Backend | Node.js 26 LTS with Fastify | Small and fast, with built-in request validation |
| Database | SQLite | One file, no database server, built-in text search, and plenty for a family. DuckDB suits analysis better than many small everyday changes |
| Database access | Drizzle | Typed queries and tracked schema changes |
| Background jobs | A small jobs table in the same database | Few jobs run at once, so no queue server is needed |
| Sign-in | A maintained library, such as Better Auth | Password and session code should not be written from scratch |
| Photos | A folder on the server, with S3-compatible storage as an option | Nothing extra to install, and easy to back up |
| Offline data | SQLite on the phone | Fast local search and directions |
| Secure connection | Caddy with a domain, or a private network such as Tailscale | Phones expect HTTPS, and both options handle certificates |
| Reminders | Notifications scheduled on the phone | [Local notifications](https://docs.expo.dev/versions/v59.0.0/sdk/notifications/) avoid sharing push credentials with every server |
| Packaging | Docker Compose | One command to start, and the same setup for everyone |

[Node.js 26 is in long-term support](https://nodejs.org/about/releases/). [Expo SDK 59 is in beta, with the stable release expected in early January 2027](https://expo.dev/changelog/sdk-59-beta.md), so a new project should start on it once it ships.

### How AI is used

One internal interface has two tasks: suggest places from a room, and find one or many items in a photo and suggest their details. Each provider is a small adapter behind it.

| Provider setting | Needs | Photos go to |
| --- | --- | --- |
| None | Nothing | Nowhere |
| Anthropic, Google or OpenAI | Key and model name | That company |
| OpenAI-compatible address | Address and model name, sometimes a key | Whoever runs that address, including your own machine |

The last option covers local models. [Ollama](https://docs.ollama.com/api/openai-compatibility), for example, accepts images through an OpenAI-compatible address.

- Every provider must return the same structured result: name, type, outline and confidence. The server checks it and rejects anything malformed.
- Models differ in how well they outline objects. If a model gives no usable outline, the user taps the spot on the photo instead.
- Low-confidence suggestions are marked “Please check” in the review screen.
- AI is never asked for directions. Those are assembled from confirmed data.

## Data model and API

Every record except users, sessions and server settings belongs to a workspace, and the API checks membership on every request.

| Entity | Main fields | Notes |
| --- | --- | --- |
| User | email, name, password hash, email verified | One account across all workspaces |
| Session | user, device, token hash, expiry | Can be ended one by one |
| Workspace | name, type, address, color, deleted at | One per property |
| Membership | user, workspace, role | Unique per user and workspace |
| Place | workspace, parent place, type, name, short code, order, position words, movable, private | The tree; parent is empty for a top-level place |
| Photo | workspace, file key, width, height, taken by | Used by places, items and loans |
| Outline | place, parent photo, shape points | Marks a place on its parent’s photo |
| Scan | workspace, purpose (map a room or add items), place, photos, status, suggestions | Holds results until reviewed |
| Item | workspace, place, name, category, tags, quantity, ownership (owned or borrowed), status, notes | Place is empty when unsorted |
| Movement | item or place, from, to, user, time | Never edited; gives the location history |
| Item event | item, user, type (looked for, found, took, put back, not here), time on phone, time received | Never edited; removed after the retention period |
| Transfer | source and destination workspace, contents, status, temporary, return date | Status: in transit, arrived or canceled |
| Person | workspace, name, phone, email | Borrowers and lenders |
| Loan | item, person, direction (lent or borrowed), quantity, start, due, returned, condition notes | Several over an item’s life |
| Invitation | workspace, email, role, token hash, expiry | Works once |

### Rules the data must enforce

- A place’s parent is always in the same workspace, and the tree has no loops.
- An item’s place is always in the item’s workspace.
- The total quantity on open loans never exceeds the item’s quantity.
- A transfer changes the workspace of the item or container, everything inside it, and their photos in one database transaction.
- An in-transit item stays with the source workspace until arrival is confirmed. Destination members see it only in their incoming list.
- Transferred items keep their loan history. The person on each loan is copied to the destination workspace.

### API outline

| Group | Example endpoints |
| --- | --- |
| Accounts | `POST /auth/sign-up`, `/auth/sign-in`, `/auth/change-password`, `/auth/forgot-password`, `/auth/reset-password`; `DELETE /me` |
| Workspaces | `GET /workspaces`, `POST /workspaces`, `POST /workspaces/:id/invitations` |
| Places | `GET /workspaces/:id/places`, `PATCH /places/:id`, `POST /places/:id/move` |
| Scans | `POST /workspaces/:id/scans`, `GET /scans/:id`, `POST /scans/:id/accept` |
| Items | `POST /workspaces/:id/items`, `POST /items/identify`, `POST /items/:id/move` |
| Transfers | `POST /transfers`, `POST /transfers/:id/arrive`, `POST /transfers/:id/cancel` |
| Finding | `GET /search?q=&workspace=`, `GET /items/:id/directions` |
| Audit | POST /items/:id/events, GET /items/:id/history |
| Loans | `POST /items/:id/loans`, `POST /loans/:id/return` |
| Sync | `GET /sync?since=`, `POST /sync` |

Server settings use `GET` and `PATCH /admin/settings` and `POST /admin/ai/test`, open to the server admin only. The server also hosts small web pages for first setup, invitations, password resets and account deletion.

## Quality requirements

The numbers below are proposed targets to confirm during the first test release.

| Area | Requirement |
| --- | --- |
| Search speed | Results appear within 1 second with 5,000 items in a workspace, online or offline |
| Item identification | With a cloud provider, one item is suggested within 5 seconds and a shelf photo of about 20 items within 20 seconds. The user can keep working meanwhile |
| Room scan | Suggestions are ready within 2 minutes of upload for a typical room with a cloud provider |
| Suggestion quality | With at least one recommended model, 80% of item names and 70% of storage units are accepted without edits, and at least 75% of clearly visible items in a shelf photo are found, measured on photos of real homes |
| Offline | Search, directions and saved photos work without a connection, or when the home server is off. New items, edits and moves wait in a queue and sync later |
| Sync conflicts | The latest edit to a field wins, and the earlier value stays in the activity list. Two different moves of one item ask the user to choose |
| Size | 20 accounts, 10 workspaces and 10,000 items per workspace on the minimum server |
| Easy setup | A person who has used Docker before gets from download to first item in 30 minutes |
| Accessibility | Works with VoiceOver, TalkBack and large text. Color is never the only signal |
| Languages | English at launch, with all text ready for translation |
| Devices | The two latest major iOS versions, Android 11 or later, and current versions of Chrome, Safari, Edge and Firefox |

### Security

Self-hosting removes most privacy concerns, because no outside company holds the data. Two exposures remain: photos sent to a cloud AI provider, and a home server that can be reached from the internet.

- The public address is off until the admin sets it. The setup guide covers a private network as the safer way to connect when away.
- Photos open only for signed-in members of the workspace, never by a guessable web address.
- Every request is checked against the user’s role in that workspace, and automated tests try to cross workspace boundaries.
- Session tokens are kept in the phone’s secure storage.
- Location data is stripped from photos on the phone before upload.
- Only the photos needed for a suggestion go to the AI provider, without names or addresses attached.
- There are no default passwords, and setup closes once the server admin exists.
- The project publishes how to report a security problem.

### Getting the app onto phones

The server is easy to share as open source, but the phone app still needs a route onto each phone. One WIMS app works with every server, because it asks for the address.

Everyone in the first family uses an iPhone except the project owner, so iPhone is the lead platform. Each feature is tested on a real iPhone before it counts as done, and Android stays supported from the first stage.

| Route | Suits | Limits |
| --- | --- | --- |
| TestFlight for iPhone | Your family during development | Needs a paid Apple developer membership, and [each build lasts up to 90 days](https://www.developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview) |
| Unlisted App Store app | Your family long term, through a private link | [Apple must approve the request](https://developer.apple.com/support/unlisted-app-distribution), and the app must be finished |
| Public App Store and Google Play | Other families | Store review and the rules below |
| Android install file (APK) from the project page | The project owner and Android users | Users must allow installs from outside the store |

Start with TestFlight and publish a new build at least every 75 days, so the family’s app never expires. Move to the App Store, unlisted or public, once version 1 is stable.

Store rules that affect the design:

- [Apple requires](https://developer.apple.com/app-store/review/guidelines/) in-app account deletion, and permission before personal data goes to a third-party AI service.
- Apple also requires consent and a visible sign while the camera records.
- Apple’s reviewers need a working login, so a store release needs a small demo server.
- [Google Play requires](https://support.google.com/googleplay/android-developer/answer/13327111) account deletion in the app and through a web link. For WIMS, the page explains that each family’s server holds its own accounts.

## Release plan

The build runs in four stages, and each must pass its check before the next begins. Manual entry comes before AI, so the app is useful even if recognition needs more tuning.

| Stage | Delivers | Passes when |
| --- | --- | --- |
| 1. Foundation | Docker setup, accounts and passwords, workspaces and switching, roles, manual places and items, search, backup, all in both the phone and web apps | An iPhone user and an Android user share a workspace on the home server and find each other’s items, at home and away |
| 2. Moves and loans | Moves, transfers between workspaces, item history, lending, borrowing, reminders, offline use, bulk actions on the web | A full bin moves between two properties with nothing lost |
| 3. AI and visual guide | Configurable AI with web settings, room scan, auto-naming, item identification, adding a whole shelf from one photo, photo directions | Suggestion quality meets its target with one cloud model, and a local model runs end to end |
| 4. Open-source release | Public repository, MIT license, setup guide, sample data, server images, Android install file | Someone outside the family installs it using only the guide |

### Acceptance tests

1. **Scan:** Recording a garage with two racks creates two named units with shelves. The user renames one, and the new name shows everywhere.
2. **Store and find:** One member stores a drill. Another member searches “drill” and reaches it using only the app’s words and photos.
3. **Move a bin:** Moving a bin with 12 items to another room updates the path of all 12.
4. **Switch workspace:** After switching from Primary house to Office, no house items appear unless “All workspaces” is on.
5. **Transfer:** A bin sent from Primary house to Vacation home shows as in transit, then appears in the vacation home after Arrived is tapped, with photos and history intact.
6. **Transfer rights:** A person who is only a viewer at the vacation home cannot send items there.
7. **Lend:** A ladder lent to a neighbor shows the neighbor’s name and due date in search. On return, the app offers its old place.
8. **Borrow:** A borrowed tent shows its lender, can be found like any other item, and leaves the active list when given back.
9. **Forgot password:** A used or expired reset link fails. A valid one sets a new password and signs out all devices.
10. **Change password:** A wrong current password is refused. A correct one signs out other devices only.
11. **Offline:** With no connection, a member can find an item, view its photos and move it. The move syncs once online.
12. **Fresh install:** On an empty machine, the example files start the server, and the setup page creates the first account.
13. **Change AI provider:** The admin switches from a cloud provider to a local model. The next item photo uses it, with no app update.
14. **No AI:** With the provider set to None, a user can still add a room, a rack, a shelf and an item.
15. **No email:** On a server without email, the admin issues a one-time code and a family member resets a password with it.
16. **Restore:** A backup restored on a new machine brings back all items, photos and accounts.
17. **Missing item:** Sam views directions to the drill on Tuesday. On Friday, Priya goes to the shelf and taps “Not here”. The app shows that Sam looked for it last, with Tuesday’s date and time.
18. **In use:** After Sam taps “Took it”, anyone who searches for the drill sees that Sam has it. After “Put back”, it shows as in place again.
19. **Home and away:** An iPhone on home Wi-Fi uses the home address. On mobile data it switches to the public address and stays signed in.
20. **Change address:** The admin changes the public address. Phones at home pick it up, and existing QR labels still open the right bins.
21. **Web and phone together:** An item added in the web app appears on a family member’s phone at the next sync, with its photo and place.
22. **Bulk transfer:** A member selects 10 items in the web app and sends them to the vacation home in one action. All 10 show as in transit on both apps.
23. **Whole shelf:** One photo of a cabinet with 8 different items leads to one review screen. The user confirms one unsure item, renames another, unticks a duplicate and adds the remaining 7 in one tap. Each has its own picture and the right shelf.
24. **Missed item:** The user draws around an item AI missed, names it, and adds it with the others.

## Risks and open decisions

| Risk | Response |
| --- | --- |
| The server’s disk fails and the inventory is lost | One-command backup, a schedule in the setup guide, and a warning if no backup has run for 30 days |
| Results vary between AI models | List tested models, check every result, and keep manual entry quick |
| Video misses items behind closed doors | Prompt the user to open doors, and treat the scan as a map of places rather than a full item list |
| AI merges or misses similar racks | Require review, and make merging, splitting and drawing quick |
| People stop updating locations | Fast batch mode, bin-level moves, and the “Not here” button to correct errors during a search |
| iPhone installs are awkward outside the App Store | Join Apple’s developer program before stage 1, use TestFlight, and move to the App Store once version 1 is stable |
| Users expect 3D maps | Leave them out of version 1. Apple’s RoomPlan would cover only some iPhones, and [a developer forum reply](https://developer.apple.com/forums/thread/840438) puts merged scans at about 2,000 square feet |
| AI misses hidden or stacked items in a crowded shelf photo | Prompt for closer photos of part of the rack, allow several photos, and make drawing a missed item quick |

### Decisions made

- **License:** MIT.
- **Hosting:** a home server.
- **Access:** home and public addresses, both configurable.
- **Phones:** iPhone first, with Android supported. A web app is also part of version 1.
- **Name:** WIMS for now. The display name lives in one setting, and the permanent app ID and QR labels avoid the name so it can change later.
- **Database:** SQLite.
- **Code and builds:** a public GitHub repository, with GitHub Actions building the Android app.

### Decisions needed

- [ ] What machine will be the home server, and does it have a domain name to use?
- [ ] Who will hold the Apple developer membership? The app is published under that person’s name.
- [ ] Is the name WIMS free to use? Check the app stores and code-hosting sites before the public release.
