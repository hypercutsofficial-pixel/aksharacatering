# Akshara Catering — Complete Deployment Guide
## Step-by-Step: Zero to Live in Under 30 Minutes

---

## WHAT YOU HAVE (4 Files)

| File | Purpose |
|---|---|
| `worker.js` | Backend brain — handles AI, database, API, notifications |
| `index.html` | Customer voice booking page |
| `admin.html` | Your private booking dashboard |
| `confirmation.html` | Post-booking receipt page shown to customer |

---

## STEP 1 — Create a Cloudflare Account

1. Go to https://cloudflare.com
2. Click **Sign Up** (top right)
3. Enter your email and a strong password
4. Verify your email address
5. You are now inside the Cloudflare dashboard

**Cost: ₹0**

---

## STEP 2 — Create the D1 Database

This is the database that stores all bookings permanently.

1. In the Cloudflare dashboard left sidebar, click **D1** (under Workers & Pages)
2. Click **Create Database**
3. Name it exactly: `akshara-db`
4. Leave region as default
5. Click **Create**
6. **IMPORTANT:** Copy and save the **Database ID** shown — you will need it in Step 4
   - It looks like: `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`

**Cost: ₹0 — Free tier: 5 million reads/day, 100k writes/day**

---

## STEP 3 — Create the Worker

This is the backend server that runs your AI and API.

1. In the Cloudflare dashboard sidebar, click **Workers & Pages**
2. Click **Create Application**
3. Click **Create Worker**
4. Name it: `akshara-worker`
5. Click **Deploy** (don't worry about the default code — you will replace it)
6. Click **Edit Code** (top right of the next screen)
7. Delete ALL the existing code in the editor
8. Open `worker.js` from your files, copy ALL its contents
9. Paste it into the Cloudflare editor
10. Click **Save and Deploy** (top right)

Your Worker URL will be: `https://akshara-worker.YOUR-SUBDOMAIN.workers.dev`
Copy this URL — you will need it in Step 7.

---

## STEP 4 — Connect the Database to the Worker

1. Go to your Worker (Workers & Pages → akshara-worker)
2. Click the **Settings** tab
3. Click **Variables** in the left sub-menu
4. Scroll down to **D1 Database Bindings**
5. Click **Add Binding**
   - Variable name: `DB`
   - D1 Database: select `akshara-db`
6. Click **Save and Deploy**

---

## STEP 5 — Add AI Binding

This connects Llama 3.1 to your Worker.

1. Stay on the same Settings → Variables page
2. Scroll down to **AI Bindings** (or Workers AI)
3. Click **Add Binding**
   - Variable name: `AI`
4. Click **Save and Deploy**

---

## STEP 6 — Set Environment Variables (Secrets)

These are your passwords and API keys stored securely.

1. Stay on Settings → Variables
2. Scroll to **Environment Variables**
3. Add each of the following by clicking **Add Variable**:

| Variable Name | Value | Notes |
|---|---|---|
| `ADMIN_PASSWORD` | Choose a strong password | e.g. Akshara@2025! |
| `JWT_SECRET` | Any long random string | e.g. AksharaJWT_secret_2025_xyz |
| `CALLMEBOT_PHONE` | Your WhatsApp number with country code | e.g. 919876543210 |
| `CALLMEBOT_APIKEY` | Your Callmebot API key | See Step 6a below |
| `GOOGLE_SHEET_URL` | Your Apps Script URL | See Step 6b below (optional) |

4. For each variable, click **Encrypt** before saving (keeps it hidden)
5. Click **Save and Deploy**

### Step 6a — Get Your Free Callmebot WhatsApp API Key

This lets the Worker send you a WhatsApp message on every new booking.

1. Open WhatsApp on your phone
2. Add this contact: +34 644 33 72 28 (this is CallMeBot's number)
3. Send this exact message to them: `I allow callmebot to send me messages`
4. Within 2 minutes you receive a reply with your API key like: `Your apikey is 12345`
5. Copy that number — that is your `CALLMEBOT_APIKEY`
6. Your `CALLMEBOT_PHONE` is your own number with country code, no + symbol
   - Example: if your number is 9876543210, enter 919876543210

### Step 6b — Set Up Google Sheets Sync (Optional but Recommended)

1. Open Google Sheets (sheets.google.com)
2. Create a new sheet, name it "Akshara Bookings"
3. Add these headers in Row 1:
   `Ref | Name | Phone | Event Type | Date | Venue | Guests | Menu | Budget | Special | Status | Submitted At`
4. Click **Extensions → Apps Script**
5. Delete the existing code and paste this:

```javascript
function doPost(e) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const data  = JSON.parse(e.postData.contents);
  sheet.appendRow([
    data.ref, data.name, data.phone, data.event_type, data.event_date,
    data.venue, data.guests, data.menu, data.budget, data.special,
    data.status, data.submitted_at
  ]);
  return ContentService.createTextOutput('OK');
}
```

6. Click **Deploy → New Deployment**
7. Type: Web App
8. Execute as: Me
9. Who has access: Anyone
10. Click **Deploy** → Copy the Web App URL
11. Paste that URL as your `GOOGLE_SHEET_URL` environment variable in Step 6

---

## STEP 7 — Update the HTML Files with Your Worker URL

Before uploading the HTML files, you must insert your Worker URL.

1. Open `index.html` in any text editor (Notepad, VS Code, etc.)
2. Find this line near the bottom:
   ```
   const WORKER_URL = 'https://akshara-worker.YOUR-SUBDOMAIN.workers.dev';
   ```
3. Replace `YOUR-SUBDOMAIN` with your actual Cloudflare subdomain
   (You can find this in the Worker dashboard — it shows the full URL)
4. Save the file

5. Open `admin.html`
6. Find the same line and replace the same way
7. Save the file

---

## STEP 8 — Deploy the HTML Files to Cloudflare Pages

1. In Cloudflare dashboard, click **Workers & Pages**
2. Click **Create Application**
3. Click **Pages** tab
4. Click **Upload Assets** (direct upload option)
5. Name the project: `aksharacatering`
6. Click **Create Project**
7. Drag and drop all 4 HTML files together:
   - `index.html`
   - `admin.html`
   - `confirmation.html`
8. Click **Deploy Site**

Your website will be live at:
- Customer page: `https://aksharacatering.pages.dev`
- Admin: `https://aksharacatering.pages.dev/admin.html`
- Confirmation: `https://aksharacatering.pages.dev/confirmation.html`

---

## STEP 9 — Test Everything End to End

### Test the Voice Agent:
1. Open `https://aksharacatering.pages.dev` on your phone (Chrome browser)
2. Tap **Tap to Begin Booking**
3. When the assistant speaks, answer each question aloud
4. Complete all 9 questions
5. Tap **Confirm & Submit Booking**
6. You should be redirected to the confirmation page with a reference like `AKS-2025-0001`
7. Within 1-2 minutes you should receive a WhatsApp message with the booking details

### Test the Admin Dashboard:
1. Open `https://aksharacatering.pages.dev/admin.html`
2. Enter the password you set in Step 6
3. You should see the booking you just submitted
4. Click **View** to open booking details
5. Change the status to **Confirmed** and click **Save Status**

---

## STEP 10 — Set Up Your Custom Domain (Optional)

If you buy a domain like `aksharacatering.in`:

1. Buy the domain from Cloudflare Registrar (cheapest, ~₹700/year)
   - Go to: Cloudflare dashboard → Domain Registration → Register Domain
2. In Pages project → Custom Domains
3. Click **Set up a custom domain**
4. Enter your domain: `aksharacatering.in`
5. It connects automatically since both are on Cloudflare

---

## TROUBLESHOOTING

**Voice agent is not speaking:**
- Make sure you are using Chrome browser (not Firefox or Safari on Android)
- Make sure you tapped the "Tap to Begin" button before speaking
- Check that your phone volume is turned up

**Admin login fails with "Cannot connect to server":**
- Double-check the WORKER_URL in admin.html is correct
- Make sure the Worker is deployed and not showing errors in Cloudflare dashboard

**Bookings are not saving:**
- Verify the DB binding is set correctly in Worker settings (Step 4)
- Check Worker logs: Workers & Pages → akshara-worker → Logs tab

**WhatsApp notification not received:**
- Re-send the activation message to CallMeBot
- Verify CALLMEBOT_PHONE has country code with no + symbol
- Verify CALLMEBOT_APIKEY is exactly as received

**AI is not responding / Worker error:**
- Verify the AI binding is set in Worker settings (Step 5)
- Check the Worker logs for error messages
- The Llama model name in worker.js must be exactly: `@cf/meta/llama-3.1-8b-instruct`

---

## SUMMARY — YOUR COMPLETE ARCHITECTURE

```
Customer (phone/desktop)
    ↓ visits
aksharacatering.pages.dev  ← Cloudflare Pages (free forever)
    ↓ speaks/types
index.html (browser)
    ↓ sends text to
akshara-worker.workers.dev  ← Cloudflare Worker (free tier)
    ↓ calls
Llama 3.1 8B  ← Workers AI (free tier: ~500 conversations/day)
    ↓ response back to browser
    ↓ on submit
D1 Database  ← Cloudflare D1 (free: 5M reads/day)
    ↓ also notifies
WhatsApp  ← Callmebot (free forever)
    ↓ also syncs
Google Sheets  ← Apps Script (free forever)
    ↓
admin.html  ← You manage bookings here
```

**Total monthly cost: ₹0**

---

## NEED HELP?

If you get stuck on any step:
1. Check the Cloudflare Worker logs (Workers & Pages → your worker → Logs)
2. Open browser DevTools (F12) → Console tab for JavaScript errors
3. Check that all environment variables are saved and encrypted
