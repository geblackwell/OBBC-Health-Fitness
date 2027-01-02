# OBBC Health & Fitness Ministry Treasury

A phone-friendly app for the Olive Branch Baptist Church Health & Fitness Ministry. Members turn in income and submit receipts. Officers confirm income, approve check requests, record payments, upload bank statements and produce financial statements.

- **The app screens** are hosted free on GitHub Pages (this repository).
- **The records** are kept in the ministry's Google account, obbc.healthfitness@gmail.com: a Google Sheet for the books, a Google Drive folder for receipts and statements, and Gmail for the emails.
- **No Claude or Google account is needed to use it.** People sign in with a ministry PIN.

| Who | PIN | What they can do |
|---|---|---|
| Members | Member PIN | Record income turned in, submit receipts, see the status of requests |
| Officers (treasurer, president, VP, secretary, pastor) | Officer PIN | Everything above, plus confirm income, approve or decline requests, mark checks paid, upload bank statements, build statements, change settings |

Emails sent automatically:
- **New check request:** sent right away to the treasurer, president and vice president, with the receipt attached.
- **Monthly statement:** on the 1st of each month at about 7 AM, last month's statement is saved as a PDF and emailed to the treasurer, president, vice president and secretary.

Reimbursement rule built into the app: approved requests are due within 15 days of submission, or at the next ministry meeting if that comes first. Ministry meetings are the first Saturday of each month, except July and December. The app works out the meeting dates on its own.

---

## Setup (about 30 minutes, done once)

### Part 1: Google (the records)

1. **Sign in to the ministry Google account, obbc.healthfitness@gmail.com.** Do every Google step below while signed in to this account (not a personal or PCPS account). Check-request alerts and monthly statements will come from this address, and it can be handed to the next treasurer.
2. **Create a new Google Sheet** at sheets.google.com. Name it `OBBC Health & Fitness Treasury`.
3. In the sheet, open **Extensions > Apps Script**.
4. Delete the sample code in `Code.gs`. Paste in the full contents of `apps-script/Code.gs` from this repository, then click **Save** (the disk icon).
5. **Set the two PINs.** Click **Project Settings** (the gear on the left). Under **Script properties**, click **Add script property** twice:
   - `MEMBER_PIN` with a code you'll share with members, for example a 6-digit number.
   - `OFFICER_PIN` with a different code for the officers only.
   Click **Save script properties**.
6. **Run setup.** Go back to **Editor**, choose `setup` from the function menu at the top, and click **Run**. Google will ask for permission. Choose obbc.healthfitness@gmail.com, then **Advanced > Go to project (unsafe) > Allow**. Google shows this warning for every personal script. Setup creates the sheet tabs, the Drive folders and the monthly schedule.
7. **Publish the backend.** Click **Deploy > New deployment**. Click the gear next to "Select type" and choose **Web app**. Set:
   - Description: `Treasury app`
   - Execute as: **Me**
   - Who has access: **Anyone**
   Click **Deploy** and copy the **Web app URL**. It ends in `/exec`.
8. (Optional) Choose `testEmail` and click **Run** to send yourself a test message.

### Part 2: GitHub (the app screens)

1. Sign in at github.com and use the repository **OBBC-Health-Fitness** (https://github.com/geblackwell/OBBC-Health-Fitness). It must stay **Public**. Only the app's code goes here. No financial records are ever stored on GitHub.
2. Click **uploading an existing file** and drag in every file from this folder, including the `apps-script` folder. Click **Commit changes**.
3. Open `config.js` in the repository and click the pencil icon. Replace `PASTE_YOUR_WEB_APP_URL_HERE` with the Web app URL from Part 1, step 7. Click **Commit changes**.
4. Go to **Settings > Pages**. Under **Build and deployment**, set **Source** to **Deploy from a branch**, the branch to **main**, and the folder to **/ (root)**. Click **Save**.
5. After a minute or two, the page shows your link, https://geblackwell.github.io/OBBC-Health-Fitness/.

### Part 3: First sign-in

1. Open the link and sign in with your name and the **officer PIN**.
2. Go to **Bank** and fill in **Ministry settings**:
   - the opening bank balance and the date the books start
   - the officers' email addresses (treasurer, president, vice president, secretary and pastor)
   - the app link (so the emails include an "Open the treasury app" button)
3. Click **Save settings**.

### Part 4: Share it

Text or email the link and the **member PIN** to the ministry. Give the **officer PIN** to the officers only. On a phone:
- **iPhone (Safari):** tap **Share**, then **Add to Home Screen**.
- **Android (Chrome):** tap the **⋮** menu, then **Add to Home screen** or **Install app**.

The app then opens from an icon with the ministry logo, like any other app.

---

## Day-to-day

| Task | Who | Where |
|---|---|---|
| Record money turned in | Anyone | Income > Record income |
| Confirm the money was received | Treasurer | Income > Confirm received |
| Submit a receipt for reimbursement | Anyone | Receipts > Submit check request |
| Approve or decline a request | President, VP or treasurer | Receipts > Approve / Decline |
| Record the check | Treasurer | Receipts > Mark check paid |
| Upload the bank statement | Treasurer | Bank > pick the month (October 2026 to September 2029) > Upload bank statement |
| Financial statement on demand | Officers | Statements > pick a month > Download PDF |
| Send a statement now | Officers | Statements > Save and email to officers |
| Resend a saved statement | Officers | Bank > Resend a financial statement > pick the month and officers |

The Google Sheet is the official ledger. The treasurer can open it at any time to sort, print or review. Every action, including who did it and when, is recorded in the **Log** tab.

## Good to know

- **Changing a PIN:** update it under Apps Script > Project Settings > Script properties. Everyone signs in again with the new PIN. Change both PINs whenever an officer leaves.
- **Updating the backend:** after editing `Code.gs`, go to **Deploy > Manage deployments**, click the pencil, set **Version** to **New version**, and click **Deploy**. The web app URL stays the same.
- **Limits:** a free Gmail account can send about 100 emails a day, which is plenty here. Uploads are limited to 15 MB per file.
- **Security:** anyone with the link and a PIN can use the app, so keep the PINs within the ministry. The PIN check runs on Google's side, and wrong guesses are slowed down and blocked after repeated tries. Receipts and bank statements stay private in the ministry's Google Drive.

## Files

| File | Purpose |
|---|---|
| `index.html`, `app.js`, `style.css` | The app screens |
| `config.js` | The one line that connects the screens to the Google backend |
| `manifest.webmanifest`, `sw.js`, icons | Let phones add the app to the home screen |
| `apps-script/Code.gs` | The Google backend (pasted into Apps Script, not run on GitHub) |

## Links

- App: https://geblackwell.github.io/OBBC-Health-Fitness/
- Ministry Google account: obbc.healthfitness@gmail.com
