# The iPhone app

Until this is done, iPhones use the web app: open WIMS in Safari, tap Share, then **Add to Home Screen**.

Apple only lets an app onto real iPhones if its maker pays for a membership. The app is built and tested in a simulated iPhone on every change, and everything for TestFlight is ready. These steps are left for the owner. They take about an hour, plus Apple's waiting time.

## 1. Join Apple's program

Go to [developer.apple.com/programs](https://developer.apple.com/programs/), select **Enroll**, and join as an individual. It costs 99 US dollars a year. Approval can take a day or two.

## 2. Register the app

1. At [developer.apple.com/account](https://developer.apple.com/account), open **Identifiers**, add an **App ID** of type **App**, and choose **Explicit** with the bundle ID `app.homeitems.mobile`. No capabilities are needed. If Apple says the ID is taken, choose another one that doesn't contain the app's name, and change `ID` in `apps/mobile/app.config.ts`. Do this before anyone installs the app.
2. At [appstoreconnect.apple.com](https://appstoreconnect.apple.com), open **Apps**, select **+**, **New App**: platform iOS, your language, the bundle ID from above, and any SKU, such as `home-items`. The name must be free in the whole App Store; it may differ from the name on the phone.

## 3. Make a key for GitHub

1. In App Store Connect, open **Users and Access**, **Integrations**, **App Store Connect API**.
2. Make a **team key** with the role **Admin**. Apple needs that role to make the signing certificate by itself.
3. Download the `.p8` file. This works only once. Note the **Key ID** and the **Issuer ID** on that page.
4. Your **Team ID** is at developer.apple.com/account, under Membership details.

## 4. Give GitHub the four secrets

In the repository on GitHub: **Settings**, **Secrets and variables**, **Actions**, **New repository secret**.

| Name                  | Value                                        |
| --------------------- | -------------------------------------------- |
| `APPLE_TEAM_ID`       | Your Team ID                                 |
| `APPLE_API_KEY_ID`    | The Key ID                                   |
| `APPLE_API_ISSUER_ID` | The Issuer ID                                |
| `APPLE_API_KEY`       | Everything in the `.p8` file, opened as text |

Never put the file itself in the repository.

## 5. Send the app

In the repository, open **Actions**, **TestFlight**, **Run workflow**. After about half an hour the build appears in App Store Connect under **TestFlight**, and Apple processes it for a few minutes more.

Only this last step, signing and sending, could not be tried without a membership. If it fails, the log of the step "Sign and send" says what Apple answered.

## 6. Invite the family

Under **TestFlight**, make an **internal testing** group. Add each person under **Users and Access** first, with a small role such as **Customer Support**. Internal testers need no review by Apple. They install Apple's TestFlight app, and open the invitation.

A build stops working after 90 days, so run step 5 again before then. The build number goes up by itself.

## Answers Apple may ask for

- **Encryption:** only standard encryption. The app already says so (`usesNonExemptEncryption: false`).
- **Privacy ("Data collection"):** choose **No, we do not collect data from this app**. Everything goes to the family's own server, never to the maker. If the server's admin turns on AI, photos go from that server to the service they chose, after each person agrees.
- **Tracking:** none.
- **Permissions:** camera, photos, contacts, Face ID, notifications and local network. The reason for each is in `apps/mobile/app.config.ts`.
- **For external testers or the App Store** (not needed for a family): Apple reviews the app and needs a server to sign in to. Set up one with sample data, and a privacy policy page.
