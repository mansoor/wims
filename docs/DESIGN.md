# WIMS design

Style values live in `packages/core/src/tokens.ts` and are used by both apps. Pictures of finished screens are in `docs/mockups/png`.

## Tokens

| Token                       | Value                             | Use                                    |
| --------------------------- | --------------------------------- | -------------------------------------- |
| background / surface        | `#F3F6F4` / `#FFFFFF`             | Page / cards                           |
| ink / muted                 | `#14211C` / `#55645D`             | Text / secondary text                  |
| line / lineSoft / lineInput | `#D5DDD8` / `#E6ECE8` / `#9AA9A1` | Cards / rows / inputs                  |
| primary / tint              | `#0E5A48` / `#E4ECE8`             | Buttons, links / quiet buttons         |
| highlight                   | `#FFC12E`                         | Where to look, always with an ink edge |
| alert                       | `#A63A12`                         | Overdue, missing, needs checking       |

Text is Hanken Grotesk and codes are JetBrains Mono, both bundled. Corners: 18 cards, 14 buttons. Controls are at least 44 high; main phone buttons 52. Status is always written in words.

## Components

Both apps: Button (primary, outline, quiet, danger, highlight), Field, Card with rows, Row with icon tile, CodeBadge, Segmented control, Sheet or dialog, PhotoOutline (picture with numbered outlines), DrawBox (drag to draw a box; corner buttons for keyboard and screen reader use), PlacePicker, StatusText, Empty, ErrorNote, Loading, OfflineBar.

## Navigation

**Phone:** tabs Find, Places, Add, Loans, More, with the workspace switcher above every main screen. Add opens the camera full screen.

**Web:** side menu Find, Places, Items, Loans, Transfers, Activity, Server settings (admin). Below 800 px the menu becomes the same five bottom tabs as the phone. Account, members and workspaces are reached from the name at the foot of the menu.

## States used everywhere

| State           | Shows                                                                 |
| --------------- | --------------------------------------------------------------------- |
| Loading         | Quiet "Loading…" after 300 ms, never a blank page                     |
| Empty           | One sentence on what belongs here, and the button that adds it        |
| Error           | What failed, in plain words, and "Try again"                          |
| Offline (phone) | A bar: "Offline. Changes will be sent later." with the number waiting |
| Offline (web)   | A bar: "Can't reach the server." Buttons that save are disabled       |
| Old version     | Full screen: which side to update, and how                            |

## Screens with a mockup

| Picture    | Phone route          | Web route            | Empty state                                          |
| ---------- | -------------------- | -------------------- | ---------------------------------------------------- |
| 01, 01b    | `/(tabs)`            | `/`                  | "Nothing looked up yet."                             |
| 02 to 02c  | `/item/[id]`         | `/items/:id`         | Step without a photo: the words, and "Add a photo"   |
| 03         | `/item/[id]/missing` | `/items/:id/missing` | "Nobody else has looked for this."                   |
| 04         | `/scan/[id]`         | `/scans/:id`         | "No places found. Add them by hand."                 |
| 05         | `/add/one`           | `/add/one`           |                                                      |
| 05a        | `/add`               | `/add`               | Camera refused: how to allow it, and "Choose photos" |
| 05b to 05d | `/scan/[id]`         | `/scans/:id`         | "Nothing found. Draw around an item."                |
| 06         | `/transfer/new`      | `/transfers/new`     |                                                      |
| 07, 07b    | `/(tabs)/loans`      | `/loans`             | "Nothing is lent out."                               |
| 09         | `/(tabs)/places`     | `/places`            | "Add your first room."                               |
| 10         | (web only)           | `/items`             | "No items yet."                                      |
| 11         | (web only)           | `/admin`             |                                                      |

## Screens without a mockup

- **Server setup** (web): heading "Set up WIMS", name, email, password twice, and a note that this account manages the server. Then "Create your first workspace".
- **Server address** (phone): "Where is your WIMS server?", one address field, "Scan the code instead", and a plain explanation of the local network question. After connecting: server name, and both addresses with a tick or a reason.
- **Sign in**: email, password, Sign in, "Forgot password?", and the family sign-in button if set up.
- **Accept invitation**: who invited you, the workspaces and roles, then name, email and password, or "Sign in to accept".
- **Second step**: code from the authenticator app, or a recovery code. **Own password**: new password twice, when someone else set the old one.
- **Forgot password**: email field, then always "If that address has an account, a link is on its way." Below: "I have a one-time code".
- **One-time code**: email, code, new password twice.
- **Change password**: current, new, new again. Says other devices will be signed out.
- **Account**: name, email, change password, two-step sign-in, devices (each with a Sign out button), notifications, app lock (phone), delete account.
- **Delete account**: lists workspaces where you are the only owner, each with "Hand over" or "Delete". Then type your password to confirm.
- **Members**: list with role, change role, remove; pending invitations; "Invite someone" with email (optional), workspaces, role, and a link to share.
- **Workspace form**: name, type, address, color, icon. Delete opens a warning with item, loan and arriving-transfer counts.
- **Browse and edit places** (phone): the photo with outlines, then rows of places inside with item counts, then items. Buttons: Add a place, Photograph this shelf, Edit. The edit form has name, type, wall, side, landmark, color, private, photo.
- **Guided room recording**: full-screen camera, a red "Recording" label, one prompt at a time ("Start at the door", "Pan slowly to the right", "Open doors and drawers", "Finish back at the door"), and "Use photos instead". Then choose which frames to keep. Pause saves the scan.
- **Draw a missed item**: the photo full width, drag a box, name field, quantity, Add.
- **Split**: same photo crop, drag two or more boxes, name each. **Merge**: tick two or more rows, "Merge", choose the name.
- **Lend / Borrow forms**: item, person (saved people first, "New person", "Pick from contacts"), quantity, date, due date, condition, photo, note, reminders.
- **Return**: quantity back, condition, and its old place already chosen.
- **Arriving transfers**: card per transfer with source, contents and "Arrived", then place picker or "Unsorted".
- **Unsorted**: items and bins with no place; tap to place, or select several.
- **Activity**: day headings and one sentence per entry.
- **Labels** (web): choose places, sheet size (Avery 5160, 5163, L7160, or A4 grid), first free position, preview, Print. (phone: show one label, share or print).
- **Web loans, transfers, activity**: the phone lists as tables, with the same words.
- **Conflict**: "You and Sam both moved the drill." Two buttons with the two places.

## Accessibility

Every photo has a text version of its step. Outlines are buttons named "Item 3, Duct tape rolls". Focus moves into dialogs and back. Text scales to 200%. Contrast is at least 4.5 to 1. Motion is removed when the system asks.
