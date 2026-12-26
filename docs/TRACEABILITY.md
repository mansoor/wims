# Traceability

Built by `pnpm trace` from requirement IDs in the plan, code comments and test titles. Do not edit by hand. CI runs every test listed here, so "Tested" means the test exists and passes on the main branch.

Must: 115 of 123 tested. Should: 13 of 22 tested. Acceptance tests: 24 of 24 automated.

## Acceptance tests

| Test | Name | Automated in |
| --- | --- | --- |
| AT-1 | Scan | `server/test/ai.test.ts`, `e2e/tests/08-photos.spec.ts` |
| AT-2 | Store and find | `e2e/tests/02-places-items.spec.ts` |
| AT-3 | Move a bin | `core/test/rules.test.ts` |
| AT-4 | Switch workspace | `core/test/rules.test.ts` |
| AT-5 | Transfer | `core/test/flows.test.ts` |
| AT-6 | Transfer rights | `core/test/flows.test.ts` |
| AT-7 | Lend | `core/test/flows.test.ts` |
| AT-8 | Borrow | `core/test/flows.test.ts` |
| AT-9 | Forgot password | `server/test/accounts.test.ts`, `e2e/tests/03-people.spec.ts` |
| AT-10 | Change password | `server/test/accounts.test.ts`, `e2e/tests/03-people.spec.ts` |
| AT-11 | Offline | `mobile/test/flows.test.tsx`, `server/test/sync.test.ts`, `e2e/tests/07-phone.spec.ts` +1 |
| AT-12 | Fresh install | `server/test/accounts.test.ts`, `e2e/tests/01-start.spec.ts` |
| AT-13 | Change AI provider | `server/test/ai.test.ts` |
| AT-14 | No AI | `server/test/ai.test.ts`, `e2e/tests/02-places-items.spec.ts`, `e2e/tests/08-photos.spec.ts` |
| AT-15 | No email | `server/test/accounts.test.ts`, `e2e/tests/03-people.spec.ts` |
| AT-16 | Restore | `server/test/backup.test.ts`, `server/test/cli.test.ts` |
| AT-17 | Missing item | `mobile/test/flows.test.tsx`, `core/test/flows.test.ts` |
| AT-18 | In use | `core/test/flows.test.ts` |
| AT-19 | Home and away | `core/test/rules.test.ts` |
| AT-20 | Change address | `server/test/routes.test.ts` |
| AT-21 | Web and phone together | `server/test/sync.test.ts`, `e2e/tests/07-phone.spec.ts`, `core/test/flows.test.ts` |
| AT-22 | Bulk transfer | `e2e/tests/02-places-items.spec.ts` |
| AT-23 | Whole shelf | `server/test/ai.test.ts`, `e2e/tests/08-photos.spec.ts` |
| AT-24 | Missed item | `e2e/tests/08-photos.spec.ts` |

## Requirements

| ID | Priority | Stage | Requirement | Code | Tests | State |
| --- | --- | --- | --- | --- | --- | --- |
| SRV-1 | Must | 1 | The server installs with Docker Compose from one example file and one settings file. |  | `e2e/tests/01-start.spec.ts` | Tested |
| SRV-2 | Must | 2 | On first start, a setup page creates the server admin account. | `server/src/routes-auth.ts`, `web/src/pages/auth.tsx` | `server/test/accounts.test.ts`, `e2e/tests/01-start.spec.ts` | Tested |
| SRV-3 | Must | 2 | On first launch, the phone app asks for a server address or scans a QR code that contains the home and public addresses. | `mobile/src/scanner.tsx`, `mobile/src/screens/start.tsx`, `web/src/pages/workspace.tsx` +1 | `mobile/test/start.test.tsx`, `server/test/routes.test.ts` | Tested |
| SRV-4 | Must | 2 | Accounts are by invitation only. The server admin can open sign-up if wanted. | `server/src/routes-auth.ts`, `web/src/pages/admin.tsx` | `server/test/accounts.test.ts` | Tested |
| SRV-5 | Must | 2 | Email is optional and uses any standard mail (SMTP) account. | `server/src/mail.ts`, `web/src/pages/admin.tsx` | `server/test/routes.test.ts`, `e2e/tests/03-people.spec.ts` | Tested |
| SRV-6 | Must | 2 | One command backs up the database and photos, and one restores them. | `server/src/backup.ts`, `server/src/routes-admin.ts`, `web/src/pages/admin.tsx` | `server/test/backup.test.ts`, `server/test/cli.test.ts`, `server/test/photos.test.ts` | Tested |
| SRV-7 | Must | 1 | Updates change the database automatically. The app says clearly when the app and server versions do not match. | `server/src/auth.ts`, `core/src/config.ts` | `server/test/accounts.test.ts`, `server/test/health.test.ts` | Tested |
| SRV-8 | Must | 1 | WIMS sends no usage data to its developers. | `server/src/auth.ts` | `server/test/accounts.test.ts` | Tested |
| SRV-9 | Should | 5 | Ready-made server images cover Intel/AMD and ARM machines, including a Raspberry Pi. |  |  | To do |
| SRV-10 | Later |  | One phone can connect to more than one WIMS server. |  |  | Not in version 1 |
| NET-1 | Must | 2 | The server admin can set and change the home and public addresses without rebuilding the server or the app. | `server/src/settings.ts`, `web/src/pages/admin.tsx` | `server/test/routes.test.ts` | Tested |
| NET-2 | Must | 2 | The app tries the home address first and switches to the public one when away. It switches back at home, without a new sign-in. | `mobile/app/_layout.tsx`, `mobile/src/net.ts`, `mobile/src/screens/more.tsx` +1 | `core/test/rules.test.ts` | Tested |
| NET-3 | Must | 2 | After an address change, phones that can still connect receive the new address automatically. Any user can also edit it by hand in the app. | `mobile/src/screens/more.tsx`, `mobile/src/state.ts`, `server/src/routes-core.ts` | `server/test/routes.test.ts` | Tested |
| NET-4 | Must | 2 | The app checks that both addresses lead to the same server before it sends sign-in details or data. | `mobile/src/net.ts`, `mobile/src/screens/start.tsx`, `server/src/routes-admin.ts` +1 | `mobile/test/start.test.tsx`, `server/test/health.test.ts` | Tested |
| NET-5 | Must | 2 | Both addresses use HTTPS. The setup guide shows how to get a certificate for a home-only address. | `core/src/identity.ts` | `mobile/test/start.test.tsx`, `core/test/rules.test.ts` | Tested |
| NET-6 | Must | 2 | Invitation and password reset links use the public address if there is one, otherwise the home address. | `server/src/settings.ts` | `server/test/accounts.test.ts` | Tested |
| NET-7 | Must | 2 | QR labels on bins hold only a permanent ID, so they still work after an address or app name change. | `mobile/src/scanner.tsx`, `web/src/pages/labels.tsx` | `mobile/test/start.test.tsx`, `server/test/routes.test.ts`, `e2e/tests/06-web.spec.ts` | Tested |
| NET-8 | Must | 2 | If only a home address is set, the app works offline when away and syncs on return. | `mobile/app/_layout.tsx`, `mobile/src/parts.tsx`, `mobile/src/state.ts` +2 | `mobile/test/flows.test.tsx`, `server/test/sync.test.ts`, `e2e/tests/07-phone.spec.ts` +1 | Tested |
| NET-9 | Must | 2 | The app explains why it needs iPhone’s local network permission, and says how to turn it on if refused. | `mobile/src/screens/start.tsx` | `mobile/test/start.test.tsx` | Tested |
| AI-1 | Must | 4 | The server admin chooses the provider: Anthropic, Google, OpenAI, any OpenAI-compatible address, or none. | `server/src/ai/index.ts` | `server/test/ai.test.ts` | Tested |
| AI-2 | Must | 4 | The admin sets the model name, key and, where needed, the address. Changing them needs no app update. | `server/src/ai/index.ts`, `server/src/settings.ts`, `web/src/pages/admin.tsx` | `server/test/ai.test.ts` | Tested |
| AI-3 | Must | 4 | A Test button sends a sample photo and reports whether the model can read images and return usable results. | `server/src/ai/index.ts`, `web/src/pages/admin.tsx` | `server/test/ai.test.ts`, `e2e/tests/08-photos.spec.ts` | Tested |
| AI-4 | Must | 4 | With AI off, every feature works through manual entry. |  | `server/test/ai.test.ts`, `e2e/tests/02-places-items.spec.ts`, `e2e/tests/08-photos.spec.ts` | Tested |
| AI-5 | Must | 4 | Keys are stored encrypted on the server and never sent to phones. | `server/src/ai/index.ts`, `server/src/settings.ts`, `web/src/pages/admin.tsx` | `server/test/ai.test.ts`, `server/test/routes.test.ts` | Tested |
| AI-6 | Must | 4 | Before the first AI use, the app names the provider that will receive photos and asks the user to agree. | `server/src/ai/index.ts`, `server/src/routes-scans.ts`, `web/src/ai.tsx` +1 | `server/test/ai.test.ts`, `e2e/tests/08-photos.spec.ts` | Tested |
| AI-7 | Must | 4 | The admin can set a monthly request limit for the server. | `server/src/ai/index.ts` | `server/test/ai.test.ts` | Tested |
| AI-8 | Should | 5 | Room scans and item photos can use different models, to balance quality and cost. | `server/src/ai/index.ts`, `server/src/settings.ts`, `web/src/pages/admin.tsx` | `server/test/ai.test.ts` | Tested |
| WS-1 | Must | 2 | A user can create several workspaces, each with a name, type (house, office, vacation home, storage unit, other), and optional address and cover photo. | `mobile/src/screens/workspace.tsx`, `web/src/pages/workspace.tsx` | `e2e/tests/01-start.spec.ts` | Tested |
| WS-2 | Must | 2 | A switcher at the top of every main screen shows the current workspace and changes it in two taps. Locations, items, loans and members all follow the switch. | `mobile/src/parts.tsx`, `web/src/space.tsx` | `e2e/tests/01-start.spec.ts` | Tested |
| WS-3 | Must | 2 | The app reopens in the last used workspace. | `mobile/src/state.ts`, `web/src/space.tsx` | `e2e/tests/01-start.spec.ts` | Tested |
| WS-4 | Must | 2 | Each workspace has its own members and roles. Access to one gives no access to another. | `core/src/engine.ts` | `server/test/routes.test.ts`, `core/test/access.test.ts` | Tested |
| WS-5 | Must | 2 | Search and loan lists have an “All workspaces” option, and each result names its workspace. | `mobile/app/(tabs)/index.tsx`, `mobile/src/screens/loans.tsx`, `web/src/pages/find.tsx` +2 | `core/test/rules.test.ts` | Tested |
| WS-6 | Must | 2 | The owner can delete a workspace after a warning that lists its item count, open loans and incoming transfers. It can be restored for 30 days. | `mobile/src/screens/workspace.tsx`, `server/src/maintenance.ts`, `web/src/pages/workspace.tsx` +3 | `e2e/tests/03-people.spec.ts`, `core/test/flows.test.ts` | Tested |
| WS-7 | Should | 5 | Each workspace can have a color and icon, so users can tell at a glance where they are. | `mobile/src/screens/workspace.tsx`, `web/src/pages/workspace.tsx` |  | To do |
| WS-8 | Later |  | With permission, the app suggests switching when the phone is at another property. |  |  | Not in version 1 |
| MOV-1 | Must | 3 | A user can move one item, several selected items, or a whole container to another place in the same workspace. | `mobile/src/parts.tsx`, `web/src/pages/item.tsx` | `mobile/test/flows.test.tsx`, `core/test/flows.test.ts`, `core/test/rules.test.ts` | Tested |
| MOV-2 | Must | 3 | A user can transfer items, containers or storage units to another workspace if they are an owner or member of both. | `mobile/src/screens/transfers.tsx`, `web/src/pages/transfers.tsx`, `core/src/commands-transfers.ts` | `core/test/flows.test.ts` | Tested |
| MOV-3 | Must | 3 | The user picks the destination place, or leaves the item in the destination’s “Unsorted” list to place later. | `mobile/src/screens/transfers.tsx`, `web/src/pages/transfers.tsx` | `core/test/flows.test.ts` | Tested |
| MOV-4 | Must | 3 | A transfer is either “Already there”, which completes at once, or “In transit”, which completes when someone confirms arrival. | `mobile/src/screens/transfers.tsx`, `web/src/pages/transfers.tsx`, `core/src/commands-transfers.ts` | `core/test/flows.test.ts` | Tested |
| MOV-5 | Must | 3 | Transferring a container or unit takes everything inside it. | `core/src/commands-transfers.ts` | `core/test/flows.test.ts` | Tested |
| MOV-6 | Must | 3 | Photos, notes, tags, history and loan records travel with the item. | `core/src/commands-transfers.ts` | `core/test/flows.test.ts` | Tested |
| MOV-7 | Must | 3 | For items with a quantity, the user can send part of it, such as 4 of 10 towels. The app then keeps one record at each place. | `mobile/src/screens/transfers.tsx`, `web/src/pages/transfers.tsx`, `core/src/commands-transfers.ts` | `core/test/flows.test.ts` | Tested |
| MOV-8 | Must | 3 | Before confirming, the app shows who will lose or gain sight of the item because the members differ. | `mobile/src/screens/transfers.tsx`, `web/src/pages/transfers.tsx`, `core/src/queries.ts` | `core/test/flows.test.ts` | Tested |
| MOV-9 | Must | 3 | An in-transit transfer can be canceled, which returns the item to its old place. | `core/src/commands-transfers.ts` | `core/test/flows.test.ts` | Tested |
| MOV-10 | Must | 3 | Every move is recorded with who, when, from and to. | `core/src/commands-items.ts` | `mobile/test/flows.test.tsx`, `core/test/flows.test.ts` | Tested |
| MOV-11 | Should | 5 | Items can be grouped into a packing list for a trip, then ticked off on arrival. | `core/src/schema.ts` | `core/test/flows.test.ts` | Tested |
| MOV-12 | Should | 5 | A transfer can be marked temporary, with a reminder to bring the item back. | `mobile/src/screens/transfers.tsx`, `web/src/pages/transfers.tsx` |  | To do |
| SCN-1 | Must | 4 | The app guides the user through recording one room at a time, with on-screen prompts to pan slowly and open doors and drawers. |  |  | To do |
| SCN-2 | Must | 4 | The user can use still photos instead of video for any room. |  |  | To do |
| SCN-3 | Must | 4 | The phone picks clear still frames from the video and uploads only those. |  |  | To do |
| SCN-4 | Must | 4 | The app detects the room type, storage units and visible shelves or drawers, and outlines each on a photo. | `core/src/commands-scans.ts` | `server/test/ai.test.ts` | Tested |
| SCN-5 | Must | 4 | A review screen lists every suggested place. The user can accept, rename, merge duplicates, delete, or draw a missed one. | `web/src/pages/scan.tsx`, `core/src/commands-scans.ts`, `core/src/suggestions.ts` | `e2e/tests/08-photos.spec.ts` | Tested |
| SCN-6 | Must | 4 | If AI is off, unavailable or wrong, the user can add every place by hand with a photo. |  |  | To do |
| SCN-7 | Must | 4 | A scan can be paused and resumed. Finished rooms are saved. | `server/src/routes-scans.ts`, `web/src/pages/scan.tsx`, `core/src/commands-scans.ts` |  | To do |
| SCN-8 | Should | 5 | Rescanning a room matches known places first and shows only additions and changes for approval. | `core/src/suggestions.ts` |  | To do |
| SCN-9 | Must | 4 | The user chooses whether to keep the full video. The default is to delete it from the app once review is done. |  |  | To do |
| SCN-10 | Later |  | Supported LiDAR iPhones can create a 3D room map for stronger directions. |  |  | Not in version 1 |
| LOC-1 | Must | 2 | The app names every detected place using the auto-naming rules. | `mobile/src/screens/place.tsx`, `web/src/pages/places.tsx`, `core/src/commands-scans.ts` +2 | `server/test/ai.test.ts`, `e2e/tests/02-places-items.spec.ts`, `core/test/rules.test.ts` | Tested |
| LOC-2 | Must | 2 | Owners and members can rename any place. The new name appears in all paths and directions at once. | `mobile/src/screens/place.tsx`, `web/src/pages/places.tsx` | `e2e/tests/02-places-items.spec.ts`, `core/test/rules.test.ts` | Tested |
| LOC-3 | Must | 2 | Places can be nested up to 8 levels, and moved under another parent. A place cannot be moved inside itself. | `core/src/commands-places.ts`, `core/src/config.ts` | `core/test/rules.test.ts` | Tested |
| LOC-4 | Must | 2 | Users can browse the tree by list or by tapping outlined regions on photos. | `mobile/app/(tabs)/places.tsx`, `mobile/src/draw.tsx`, `mobile/src/parts.tsx` +3 | `e2e/tests/02-places-items.spec.ts` | Tested |
| LOC-5 | Must | 2 | Deleting a place that holds items requires moving the contents first or sending them to “Unsorted”. | `mobile/src/screens/place.tsx`, `web/src/pages/places.tsx`, `core/src/commands-places.ts` | `core/test/rules.test.ts` | Tested |
| LOC-6 | Must | 2 | Moving a fixed place gives it a new short code. A container keeps its code unless the destination workspace already uses it. Printed QR labels always keep working. | `core/src/commands-places.ts`, `core/src/naming.ts` | `core/test/flows.test.ts`, `core/test/rules.test.ts` | Tested |
| LOC-7 | Should | 5 | The app creates printable QR labels. Scanning one opens the place and its contents for signed-in members only. | `mobile/app/(tabs)/places.tsx`, `mobile/src/parts.tsx`, `mobile/src/scanner.tsx` +1 | `mobile/test/start.test.tsx`, `e2e/tests/06-web.spec.ts` | Tested |
| LOC-8 | Should | 5 | A place can be marked private, so only chosen members see it and its contents. | `mobile/src/screens/place.tsx`, `web/src/pages/places.tsx`, `core/src/commands-places.ts` +2 | `core/test/flows.test.ts`, `core/test/rules.test.ts` | Tested |
| ITM-1 | Must | 4 | The user takes or picks a photo, and the app suggests a name, category, color, brand if visible, and tags. | `server/src/routes-scans.ts`, `web/src/pages/add.tsx` | `server/test/ai.test.ts`, `e2e/tests/08-photos.spec.ts` | Tested |
| ITM-2 | Must | 2 | The user can edit every suggestion before saving, or skip AI and type the details. | `mobile/src/screens/item.tsx`, `web/src/pages/add.tsx` | `e2e/tests/02-places-items.spec.ts`, `e2e/tests/08-photos.spec.ts` | Tested |
| ITM-3 | Must | 2 | The user chooses the place from recent places, search, the photo map, or a QR scan. | `mobile/src/parts.tsx`, `web/src/picker.tsx`, `core/src/queries.ts` | `e2e/tests/02-places-items.spec.ts` | Tested |
| ITM-4 | Must | 4 | One photo of a rack, shelf or drawer can add many items at once, after a review. Details are under “Adding many items from one photo”. |  |  | To do |
| ITM-5 | Must | 2 | Batch mode keeps the place fixed while the user photographs one item after another. | `mobile/src/parts.tsx`, `mobile/src/screens/item.tsx`, `web/src/api.ts` +1 | `server/test/photos.test.ts`, `server/test/routes.test.ts`, `e2e/tests/02-places-items.spec.ts` | Tested |
| ITM-6 | Must | 2 | An item stores name, photos (up to 10), category, tags, quantity, notes, and optional serial number, purchase date and value. | `mobile/src/screens/item.tsx`, `web/src/pages/add.tsx`, `core/src/commands-places.ts` +1 | `server/test/sync.test.ts`, `e2e/tests/02-places-items.spec.ts` | Tested |
| ITM-7 | Must | 2 | An item can be saved without a place and appears in “Unsorted” until placed. | `mobile/src/screens/item.tsx`, `mobile/src/screens/place.tsx`, `web/src/pages/add.tsx` +1 | `core/test/flows.test.ts` | Tested |
| ITM-8 | Should | 5 | The app warns when a new item looks like an existing one in the workspace. | `mobile/src/screens/item.tsx`, `server/src/routes-scans.ts`, `web/src/pages/add.tsx` +2 | `core/test/rules.test.ts` | Tested |
| ITM-9 | Must | 2 | Deleted items can be restored for 30 days. | `mobile/src/screens/more.tsx`, `server/src/maintenance.ts`, `web/src/pages/items.tsx` +1 | `e2e/tests/02-places-items.spec.ts`, `core/test/flows.test.ts` | Tested |
| ITM-10 | Should | 5 | A workspace owner can export items and places as a CSV file with photos. |  |  | To do |
| BLK-1 | Must | 4 | The Add button opens the camera in “Whole shelf” mode, with “One item” one tap away. | `web/src/pages/scan.tsx` |  | To do |
| BLK-2 | Must | 4 | The user can photograph a whole rack or part of one, and take up to 10 photos in one session for wide or deep racks. | `web/src/pages/scan.tsx`, `core/src/commands-places.ts`, `core/src/config.ts` | `server/test/ai.test.ts` | Tested |
| BLK-3 | Must | 4 | AI outlines each separate item it can see and suggests a name, category and quantity. Identical items are grouped, such as “3 spray paint cans”. | `web/src/pages/scan.tsx` | `server/test/ai.test.ts`, `e2e/tests/08-photos.spec.ts` | Tested |
| BLK-4 | Must | 4 | Nothing is saved until the user confirms it on the review screen. | `web/src/pages/scan.tsx`, `core/src/commands-scans.ts` | `server/test/ai.test.ts`, `e2e/tests/08-photos.spec.ts`, `core/test/flows.test.ts` | Tested |
| BLK-5 | Must | 4 | The review screen shows the photo with numbered outlines above a matching list. Tapping an outline or its row highlights both. | `web/src/pages/scan.tsx` | `e2e/tests/08-photos.spec.ts` | Tested |
| BLK-6 | Must | 4 | Each suggestion can be ticked or unticked, renamed, given another quantity or category, or removed. | `web/src/pages/scan.tsx` | `e2e/tests/08-photos.spec.ts` | Tested |
| BLK-7 | Must | 4 | Unsure suggestions and possible duplicates appear first and start unticked, with the reason shown. | `web/src/pages/scan.tsx`, `core/src/suggestions.ts`, `core/src/words.ts` | `server/test/ai.test.ts`, `e2e/tests/08-photos.spec.ts`, `core/test/rules.test.ts` | Tested |
| BLK-8 | Must | 4 | The user can draw around an item AI missed, split one suggestion into several, or merge several into one. | `mobile/src/draw.tsx`, `web/src/boxes.tsx`, `web/src/pages/scan.tsx` +1 | `e2e/tests/08-photos.spec.ts`, `core/test/rules.test.ts` | Tested |
| BLK-9 | Must | 4 | The user sets the place once for all items. If the photo covers several shelves, each item gets a suggested shelf that can be changed for one item or a group. | `web/src/pages/scan.tsx`, `core/src/suggestions.ts` | `e2e/tests/08-photos.spec.ts`, `core/test/flows.test.ts` | Tested |
| BLK-10 | Must | 4 | One button adds every ticked item and shows the count, such as “Add 6 items”. Each item keeps its own crop of the photo as its picture. | `server/src/photos.ts`, `web/src/pages/scan.tsx`, `core/src/commands-scans.ts` | `server/test/ai.test.ts`, `e2e/tests/08-photos.spec.ts`, `core/test/flows.test.ts` | Tested |
| BLK-11 | Must | 4 | For a possible duplicate, the user can skip it, add to the existing quantity, or add it as a new item. | `web/src/pages/scan.tsx`, `core/src/commands-scans.ts` | `e2e/tests/08-photos.spec.ts`, `core/test/flows.test.ts` | Tested |
| BLK-12 | Must | 4 | The same item seen in overlapping photos is suggested only once. | `web/src/pages/scan.tsx`, `core/src/suggestions.ts` | `server/test/ai.test.ts`, `e2e/tests/08-photos.spec.ts`, `core/test/rules.test.ts` | Tested |
| BLK-13 | Must | 4 | An unfinished review is saved as a draft. Photos taken offline wait and are identified once the phone reconnects. | `server/src/routes-scans.ts`, `web/src/pages/scan.tsx`, `core/src/commands-scans.ts` +1 | `server/test/ai.test.ts`, `server/test/sync.test.ts`, `e2e/tests/08-photos.spec.ts` | Tested |
| BLK-14 | Must | 4 | With AI off, the user draws around items on the same photo and types their names. | `web/src/pages/scan.tsx`, `core/src/suggestions.ts` | `e2e/tests/08-photos.spec.ts` | Tested |
| BLK-15 | Should | 5 | The user can undo the whole group just after adding it. | `web/src/pages/scan.tsx`, `core/src/commands-scans.ts` | `core/test/access.test.ts`, `core/test/flows.test.ts` | Tested |
| BLK-16 | Should | 5 | A closed box or bin is suggested as a container, with an offer to photograph what is inside. | `web/src/pages/scan.tsx`, `core/src/commands-scans.ts`, `core/src/suggestions.ts` | `core/test/flows.test.ts` | Tested |
| BLK-17 | Should | 5 | A new photo of a shelf already stocked shows only what looks added or gone. | `web/src/pages/scan.tsx`, `core/src/suggestions.ts` |  | To do |
| FND-1 | Must | 2 | Search matches name, category, tags, notes and place names, and tolerates small typing errors. | `mobile/app/(tabs)/index.tsx`, `core/src/ddl.ts`, `core/src/search.ts` | `mobile/test/flows.test.tsx`, `e2e/tests/02-places-items.spec.ts`, `core/test/rules.test.ts` | Tested |
| FND-2 | Must | 2 | Results show the item photo, workspace, full path and status: in place, in use, missing, in transit, lent out or borrowed. | `mobile/app/(tabs)/index.tsx`, `mobile/src/parts.tsx`, `web/src/pages/find.tsx` +2 | `e2e/tests/02-places-items.spec.ts` | Tested |
| FND-3 | Must | 3 | The result gives word directions built from saved position words, such as “Garage, left of the water heater, Metal rack 1, second shelf from the top, Camping bin”. | `mobile/src/screens/item.tsx`, `web/src/pages/item.tsx`, `core/src/directions.ts` | `mobile/test/flows.test.tsx`, `core/test/rules.test.ts` | Tested |
| FND-4 | Must | 3 | The result shows a photo for each step, from room to unit to shelf to container, with the target outlined. | `mobile/src/screens/item.tsx`, `mobile/src/ui.tsx`, `web/src/pages/item.tsx` +1 | `core/test/rules.test.ts` | Tested |
| FND-5 | Must | 3 | If a step has no photo, the app shows the words for it and offers to add one. | `mobile/src/screens/item.tsx`, `web/src/pages/item.tsx`, `core/src/directions.ts` | `core/test/rules.test.ts` | Tested |
| FND-6 | Must | 3 | For a lent item, the app shows who has it, since when, and when it is due back. | `mobile/src/screens/item.tsx`, `web/src/pages/item.tsx`, `core/src/status.ts` | `core/test/flows.test.ts` | Tested |
| FND-7 | Must | 3 | “Found it” and “Not here” buttons confirm or question the location. “Not here” shows who looked for it last, when, and its past places, then lets the user move the item or mark it missing. | `mobile/src/screens/item.tsx`, `web/src/pages/item.tsx`, `core/src/commands-items.ts` | `e2e/tests/02-places-items.spec.ts` | Tested |
| FND-8 | Should | 5 | Search understands everyday words, so “thing to hang pictures” can find a hammer. | `core/src/commands-items.ts`, `core/src/everyday-words.ts` | `core/test/rules.test.ts` | Tested |
| FND-9 | Later |  | The user can search by photo or by voice. |  |  | Not in version 1 |
| AUD-1 | Must | 3 | The app records who opened an item from a search or viewed its directions, and when. Only appearing in a list of results does not count. | `mobile/src/screens/item.tsx`, `web/src/pages/item.tsx`, `core/src/commands-items.ts` | `mobile/test/flows.test.tsx`, `core/test/flows.test.ts` | Tested |
| AUD-2 | Must | 3 | When a user taps “Not here”, the app shows the last other person who looked for the item, with date and time. The current user’s own search is left out. | `mobile/src/screens/item.tsx`, `web/src/pages/item.tsx`, `core/src/dates.ts` +1 | `e2e/tests/03-people.spec.ts`, `core/test/flows.test.ts` | Tested |
| AUD-3 | Must | 3 | The same screen shows who last confirmed the item in place, who last moved it, and any open loan or transfer. | `mobile/src/screens/item.tsx`, `web/src/pages/item.tsx`, `core/src/queries.ts` | `core/test/flows.test.ts` | Tested |
| AUD-4 | Must | 3 | After viewing directions, the user can tap “Found it”, “Took it” or “Not here”. “Took it” marks the item as in use by that person until they tap “Put back”. | `mobile/src/screens/item.tsx`, `web/src/pages/item.tsx`, `core/src/commands-items.ts` | `mobile/test/flows.test.tsx`, `e2e/tests/02-places-items.spec.ts`, `core/test/flows.test.ts` | Tested |
| AUD-5 | Must | 3 | Search results show “In use by Sam since Tuesday” before anyone goes to look. | `core/src/status.ts` | `core/test/flows.test.ts`, `core/test/rules.test.ts` | Tested |
| AUD-6 | Must | 3 | Each item has a history of lookups, finds, moves, loans and “Not here” reports, newest first. Containers show the same history for the whole bin. | `mobile/src/screens/item.tsx`, `web/src/pages/item.tsx`, `core/src/queries.ts` | `core/test/flows.test.ts` | Tested |
| AUD-7 | Must | 3 | Owners and members can see the history. Viewers cannot, but their own lookups are recorded. | `core/src/queries.ts`, `core/src/sync.ts` | `server/test/sync.test.ts`, `e2e/tests/03-people.spec.ts`, `core/test/flows.test.ts` | Tested |
| AUD-8 | Must | 3 | History entries cannot be edited. They are kept for 12 months by default, and the server admin can change the period. | `mobile/src/screens/item.tsx`, `server/src/maintenance.ts`, `server/src/settings.ts` +3 | `core/test/flows.test.ts` | Tested |
| AUD-9 | Must | 3 | Lookups made offline keep their original time and sync later. The app says if its history may be out of date. | `mobile/src/screens/item.tsx`, `mobile/src/screens/more.tsx`, `mobile/src/state.ts` +1 | `mobile/test/flows.test.tsx`, `server/test/sync.test.ts`, `e2e/tests/07-phone.spec.ts` +1 | Tested |
| AUD-10 | Should | 5 | From the missing-item screen, the user can ask the last person “Do you have this?” The question appears in their app, with Yes and No replies. | `mobile/src/screens/item.tsx`, `mobile/src/screens/more.tsx`, `web/src/pages/item.tsx` +3 | `mobile/test/flows.test.tsx`, `e2e/tests/03-people.spec.ts`, `core/test/flows.test.ts` | Tested |
| AUD-11 | Should | 5 | When a missing item is found, everyone who reported it missing is told where it is. | `core/src/commands-items.ts`, `core/src/notice-text.ts` | `core/test/flows.test.ts` | Tested |
| LON-1 | Must | 3 | A user can mark an item as lent, recording the borrower, date, quantity, optional due date, condition photo and note. | `mobile/src/parts.tsx`, `web/src/people.tsx` | `mobile/test/flows.test.tsx`, `e2e/tests/02-places-items.spec.ts`, `core/test/flows.test.ts` | Tested |
| LON-2 | Must | 3 | A user can add a borrowed item, recording the lender, date, optional due date, condition photo and where it is stored. | `mobile/src/parts.tsx`, `web/src/people.tsx` | `core/test/flows.test.ts` | Tested |
| LON-3 | Must | 3 | People are saved once per workspace with a name and optional phone and email, then reused. Phone contacts are read only if the user picks one. | `mobile/src/parts.tsx`, `mobile/src/platform/contacts.ts`, `web/src/people.tsx` +1 | `mobile/test/flows.test.tsx`, `core/test/flows.test.ts` | Tested |
| LON-4 | Must | 3 | A Loans screen has “Lent” and “Borrowed” tabs, with overdue items first. | `mobile/src/screens/loans.tsx`, `web/src/pages/loans.tsx`, `core/src/queries.ts` | `e2e/tests/02-places-items.spec.ts` | Tested |
| LON-5 | Must | 3 | Marking a lent item as returned asks for its condition and offers its previous place. | `mobile/src/screens/loans.tsx`, `web/src/pages/loans.tsx`, `core/src/commands-loans.ts` | `e2e/tests/02-places-items.spec.ts`, `core/test/flows.test.ts` | Tested |
| LON-6 | Must | 3 | Marking a borrowed item as given back removes it from the active inventory and keeps the loan record. | `mobile/src/screens/loans.tsx`, `web/src/pages/loans.tsx`, `core/src/commands-loans.ts` | `core/test/flows.test.ts` | Tested |
| LON-7 | Must | 3 | The app reminds the user before the due date, on the day, and weekly while overdue. Reminders can be changed or turned off per loan. | `mobile/src/parts.tsx`, `mobile/src/platform/notify.ts`, `mobile/src/screens/loans.tsx` +3 | `mobile/test/flows.test.tsx`, `core/test/rules.test.ts` | Tested |
| LON-8 | Must | 3 | Loan history can be viewed by item and by person. | `mobile/src/screens/item.tsx`, `mobile/src/screens/loans.tsx`, `web/src/pages/item.tsx` +2 | `core/test/flows.test.ts` | Tested |
| LON-9 | Should | 5 | Partial returns are supported, such as 2 of 6 chairs. | `mobile/src/screens/loans.tsx`, `web/src/pages/loans.tsx`, `core/src/commands-loans.ts` | `core/test/flows.test.ts` | Tested |
| LON-10 | Should | 5 | The user can send the borrower a ready-written reminder through their own messaging or email app. | `mobile/src/screens/loans.tsx`, `web/src/pages/loans.tsx`, `core/src/reminders.ts` |  | To do |
| LON-11 | Must | 3 | A borrowed item cannot be lent on or transferred to another workspace without a warning that names its owner. | `mobile/src/parts.tsx`, `web/src/people.tsx`, `core/src/commands-loans.ts` | `core/test/flows.test.ts` | Tested |
| ACC-1 | Must | 2 | An invited person creates an account with email and password. The address is verified if the server has email set up. | `mobile/src/screens/start.tsx`, `server/src/routes-auth.ts`, `web/src/pages/auth.tsx` | `server/test/accounts.test.ts`, `e2e/tests/03-people.spec.ts` | Tested |
| ACC-2 | Must | 2 | Passwords have at least 12 characters and are checked against known leaked passwords. | `server/src/passwords.ts`, `core/src/config.ts` | `server/test/accounts.test.ts` | Tested |
| ACC-3 | Must | 2 | Change password (signed in): the user enters the current and new password. All other devices are signed out. | `mobile/src/screens/account.tsx`, `server/src/routes-auth.ts`, `web/src/pages/account.tsx` | `server/test/accounts.test.ts`, `e2e/tests/03-people.spec.ts` | Tested |
| ACC-4 | Must | 2 | Reset password while signed in: a user who has forgotten the current password can request a reset link from Settings, or a one-time code from the server admin if email is not set up. | `mobile/src/screens/account.tsx`, `server/src/routes-auth.ts`, `web/src/pages/account.tsx` | `server/test/accounts.test.ts`, `e2e/tests/03-people.spec.ts` | Tested |
| ACC-5 | Must | 2 | Forgot password (signed out): the user enters an email and receives a reset link. The screen shows the same message whether or not the account exists. Without email, the server admin issues a one-time code. A locked-out admin resets the password with a command on the server. | `mobile/src/screens/start.tsx`, `server/src/auth.ts`, `server/src/cli.ts` +4 | `server/test/accounts.test.ts`, `server/test/cli.test.ts`, `e2e/tests/03-people.spec.ts` | Tested |
| ACC-6 | Must | 2 | Reset links and codes work once and expire after 30 minutes. A completed reset signs out every device. | `mobile/src/screens/start.tsx`, `server/src/auth.ts`, `server/src/routes-auth.ts` +2 | `server/test/accounts.test.ts`, `e2e/tests/03-people.spec.ts` | Tested |
| ACC-7 | Must | 2 | The app tells the user about any password or email change, and also by email if it is set up. | `server/src/routes-auth.ts`, `core/src/notice-text.ts` | `server/test/accounts.test.ts` | Tested |
| ACC-8 | Must | 2 | Repeated failed sign-ins and reset requests are slowed by account and by network address. | `server/src/throttle.ts` | `server/test/accounts.test.ts` | Tested |
| ACC-9 | Should | 5 | The user can see signed-in devices and sign out any of them. | `mobile/src/net.ts`, `mobile/src/screens/account.tsx`, `server/src/routes-auth.ts` | `mobile/test/flows.test.tsx`, `server/test/accounts.test.ts`, `e2e/tests/03-people.spec.ts` | Tested |
| ACC-10 | Must | 2 | The user can delete the account in the app. A sole owner must first hand over or delete each workspace. | `mobile/src/screens/account.tsx`, `server/src/routes-auth.ts`, `web/src/pages/account.tsx` | `server/test/accounts.test.ts` | Tested |
| ACC-11 | Should | 5 | The user can sign in through the family’s own OpenID Connect sign-in server. | `web/src/pages/admin.tsx` |  | To do |
| ACC-12 | Should | 5 | The app can be locked with Face ID or fingerprint. |  |  | To do |
| MEM-1 | Must | 2 | An owner can invite people to one or more workspaces by email or share link, with a role for each. Invitations expire after 7 days. | `mobile/src/screens/start.tsx`, `mobile/src/screens/workspace.tsx`, `server/src/routes-auth.ts` +3 | `mobile/test/start.test.tsx`, `server/test/accounts.test.ts`, `e2e/tests/03-people.spec.ts` | Tested |
| MEM-2 | Must | 2 | An owner can change roles and remove members. Removal takes effect on the member’s next connection and clears that workspace from their phone. | `mobile/src/platform/photos.ts`, `mobile/src/screens/workspace.tsx`, `core/src/commands-workspaces.ts` +1 | `server/test/accounts.test.ts`, `server/test/sync.test.ts`, `e2e/tests/03-people.spec.ts` +2 | Tested |
| MEM-3 | Must | 2 | Every workspace always has at least one owner. | `mobile/src/screens/workspace.tsx`, `core/src/commands-workspaces.ts` | `mobile/test/flows.test.tsx`, `core/test/flows.test.ts` | Tested |
| MEM-4 | Must | 2 | An activity list shows who added, moved, lent or deleted what. | `mobile/src/screens/more.tsx`, `web/src/pages/activity.tsx`, `core/src/history-text.ts` +1 | `e2e/tests/03-people.spec.ts` | Tested |
| MEM-5 | Must | 2 | Loan reminders are scheduled on each phone, so they need no push service. Invitations and arriving transfers appear inside the app. Each type can be turned off. | `mobile/src/platform/notify.ts`, `mobile/src/screens/more.tsx`, `mobile/src/state.ts` +4 | `mobile/test/flows.test.tsx`, `server/test/accounts.test.ts`, `core/test/rules.test.ts` | Tested |
| WEB-1 | Must | 2 | Members sign in at the server’s address with the same account and roles as on the phone. | `server/src/routes-auth.ts`, `web/src/pages/auth.tsx` | `e2e/tests/01-start.spec.ts` | Tested |
| WEB-2 | Must | 2 | The web app covers workspaces, search, directions, places, items, loans, transfers, item history and account settings. |  | `e2e/tests/03-people.spec.ts` | Tested |
| WEB-3 | Must | 3 | Users can select many items in a table to move, tag or transfer them together. | `web/src/pages/items.tsx` | `e2e/tests/02-places-items.spec.ts` | Tested |
| WEB-4 | Must | 2 | The server admin manages addresses, AI, email, accounts and backups from the web app. | `server/src/auth.ts`, `server/src/routes-admin.ts`, `web/src/pages/admin.tsx` | `server/test/backup.test.ts`, `server/test/routes.test.ts`, `e2e/tests/03-people.spec.ts` | Tested |
| WEB-5 | Must | 4 | Room scanning stays on the phone. The web app can review and correct scan results. | `web/src/pages/scan.tsx` | `e2e/tests/08-photos.spec.ts` | Tested |
| WEB-6 | Must | 4 | Users can add items in the web app by uploading photos, with the same AI suggestions and review screen, including many items from one photo. | `web/src/pages/scan.tsx` | `e2e/tests/08-photos.spec.ts` | Tested |
| WEB-7 | Must | 2 | The web app needs a connection to the server; offline use is for phones only. | `web/src/api.ts` | `e2e/tests/06-web.spec.ts` | Tested |
| WEB-8 | Must | 2 | Pages adjust to narrow windows and remain usable in a phone browser. | `web/src/pages/more.tsx` | `e2e/tests/04-every-page.spec.ts`, `e2e/tests/05-every-page-narrow.spec.ts`, `e2e/tests/06-web.spec.ts` +1 | Tested |
| WEB-9 | Should | 5 | QR labels can be laid out and printed on standard label sheets. | `web/src/pages/labels.tsx` | `e2e/tests/06-web.spec.ts` | Tested |
