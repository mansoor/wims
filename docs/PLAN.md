# WIMS build plan

Each task ends with its check passing and `STATUS.md` updated. AT-n is acceptance test n in the requirements. "Matrix" is the test that tries every command and query as a stranger, viewer, member and owner.

## Stage 1: documents and foundation

| Task                                                | Requirements | Check                                                    |
| --------------------------------------------------- | ------------ | -------------------------------------------------------- |
| 1.1 Documents and self-review                       | all          | Traceability script finds no requirement without a stage |
| 1.2 Workspace, lint, types, test setup              |              | `pnpm check`                                             |
| 1.3 Server with `/health`, SQLite and migrations    | SRV-7, SRV-8 | API test                                                 |
| 1.4 First web and phone app reading `/health`       |              | Browser and component tests                              |
| 1.5 Compose files for use, development and tests    | SRV-1        | `pnpm test:docker`                                       |
| 1.6 Public repository, CI, secret scan, Android APK |              | Green CI run                                             |

## Stage 2: accounts, workspaces, places, items

| Task                                                                          | Requirements                                   | Check                           |
| ----------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------- |
| 2.1 Core engine: schema, commands, queries, one access check                  | WS-4, MEM-2, MEM-3                             | Matrix, unit tests              |
| 2.2 Setup, sign-in, invitations, passwords, codes, throttling, delete account | SRV-2, SRV-4, SRV-5, ACC-1 to 8, ACC-10, NET-6 | API tests, AT-9, 10, 12, 15     |
| 2.3 Workspaces and members                                                    | WS-1 to 6, MEM-1 to 5                          | API tests, AT-4                 |
| 2.4 Places: tree, codes, naming, move, delete                                 | LOC-1 to 6                                     | Unit and API tests, AT-3        |
| 2.5 Items, Unsorted, restore, photos                                          | ITM-2, 3, 5 to 7, 9                            | API tests, AT-14                |
| 2.6 Search                                                                    | FND-1, 2                                       | Unit tests on typos, speed test |
| 2.7 Addresses and identity                                                    | NET-1 to 9, SRV-3                              | Client tests, AT-19, 20         |
| 2.8 Backup and restore                                                        | SRV-6                                          | Command test, AT-16             |
| 2.9 Web screens for all of these                                              | WEB-1, 2, 4, 7, 8                              | Browser tests and screenshots   |
| 2.10 Phone screens for all of these                                           | WS-2, 3, 5                                     | Component tests and screenshots |

## Stage 3: finding, history, moves, loans, offline

| Task                                    | Requirements      | Check                                    |
| --------------------------------------- | ----------------- | ---------------------------------------- |
| 3.1 Directions wording and steps        | FND-3 to 5, 7     | Unit tests, AT-2                         |
| 3.2 Lookups, history, not here, took it | AUD-1 to 9, FND-6 | AT-17, 18                                |
| 3.3 Moves, transfers, part quantities   | MOV-1 to 10       | Unit tests, AT-5, 6                      |
| 3.4 Lending and borrowing               | LON-1 to 8, 11    | AT-7, 8                                  |
| 3.5 Sync, queue, conflicts              | NET-8, AUD-9      | Two-phone test, AT-11, 21                |
| 3.6 Reminders on the phone              | LON-7, MEM-5      | Schedule unit tests                      |
| 3.7 Web table with bulk actions         | WEB-3             | AT-22                                    |
| 3.8 Screens on web and phone            |                   | Browser and component tests, screenshots |

## Stage 4: AI and photos

| Task                                        | Requirements         | Check                                               |
| ------------------------------------------- | -------------------- | --------------------------------------------------- |
| 4.1 Provider interface, five adapters, fake | AI-1 to 7            | Adapter tests against local stand-in servers, AT-13 |
| 4.2 Scan records, jobs, drafts              | BLK-4, 13, SCN-7     | API tests                                           |
| 4.3 Whole-shelf photo and review            | BLK-1 to 14, ITM-4   | AT-23, 24 on web and phone                          |
| 4.4 One item from a photo                   | ITM-1, 2             | Browser test                                        |
| 4.5 Room scan and review, frame picking     | SCN-1 to 7, 9, LOC-1 | AT-1                                                |
| 4.6 Web review and upload                   | WEB-5, 6             | Browser test                                        |

## Stage 5: "Should", in order of everyday value

| Task                                                                 | Requirements         |
| -------------------------------------------------------------------- | -------------------- |
| 5.1 Undo a group, duplicate warning, container offer, shelf re-photo | BLK-15 to 17, ITM-8  |
| 5.2 Ask the last person, tell reporters                              | AUD-10, 11           |
| 5.3 Partial return, ready-written reminder                           | LON-9, 10            |
| 5.4 QR labels, scan and sheets                                       | LOC-7, WEB-9         |
| 5.5 Everyday words in search                                         | FND-8                |
| 5.6 Workspace color and icon                                         | WS-7                 |
| 5.7 Temporary transfers and packing lists                            | MOV-11, 12           |
| 5.8 Devices, app lock, family sign-in                                | ACC-9, 11, 12        |
| 5.9 Private places                                                   | LOC-8                |
| 5.10 CSV export                                                      | ITM-10               |
| 5.11 Two AI models, rescan matching                                  | AI-8, SCN-8          |
| 5.12 Server images for two processor types                           | SRV-9                |
| 5.13 Two-step sign-in, passwords given by owners, comments           | ACC-13, 14, MEM-6, 7 |

## Stage 6: quality

Accessibility scans on every web page; 10,000-item speed tests; security review with fixes; update and restore tests from an older database; error wording; side-by-side check of all 19 pictures.

## Stage 7: release

README with screenshots, `docs/SETUP.md`, `BACKUP.md`, `UPDATE.md`, `IPHONE.md`, `CONTRIBUTING.md`, `SECURITY.md`, sample data, `v1.0.0` with signed APK, checksum and server images; clean-copy test from the public repository.
