# JM Details — booking setup

The booking form is live in the code, but it needs four things connected before it can take real bookings. Until then, the site shows customers a "call or text (305) 927-8595" message instead of open times.

## 1. Google Calendar (so bookings land on your calendar)
1. Go to console.cloud.google.com, create a project called "JM Details Booking", then enable the **Google Calendar API**.
2. IAM & Admin → Service Accounts → Create. Name it `jm-booking`. Open it → Keys → Add key → JSON. A file downloads.
3. In Google Calendar (calendar.google.com) open the calendar you want bookings on → Settings and sharing → **Share with specific people** → add the service account's email (the `client_email` in the JSON file) with permission **Make changes to events**.
4. On the same page, copy the **Calendar ID** (under "Integrate calendar").

## 2. Text messages (Twilio)
1. Create an account at twilio.com and buy a US phone number.
2. US texting requires registration (A2P 10DLC for a local number, or toll-free verification). This takes days to a couple of weeks and has small monthly and per-text fees. Until it is approved, texts may be blocked. Bookings and calendar events still work.
3. Copy the Account SID and Auth Token from the Twilio console.

> Texts are off for now. When Twilio is approved, set `"smsEnabled": true` in `catalog.json` (this also shows the text-consent checkbox on the form).

## 3. Vercel environment variables
In Vercel → your project → Settings → Environment Variables, add these, then redeploy:

| Name | Value |
|---|---|
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | `client_email` from the JSON file |
| `GOOGLE_PRIVATE_KEY` | `private_key` from the JSON file (paste it whole, including the BEGIN/END lines) |
| `GOOGLE_CALENDAR_ID` | the Calendar ID from step 1 |
| `TWILIO_ACCOUNT_SID` | from Twilio |
| `TWILIO_AUTH_TOKEN` | from Twilio |
| `TWILIO_FROM_NUMBER` | your Twilio number, like `+13055550123` |
| `OWNER_PHONE` | optional, your cell. Defaults to +13059278595 |

## 4. Apple Calendar
On your iPhone: Settings → Calendar → Accounts → Add Account → Google, and sign in with the account that owns the calendar. Bookings then appear in the Apple Calendar app.

## How it works
- Open times come from your calendar. Anything already on it blocks that time, plus a 30-minute buffer on each side.
- **To block time off** (a day off, a vacation), create an event on that calendar and set it to **Busy**. All-day events default to "Free", so switch them to Busy.
- Hours, service lengths, buffer and booking window are in `catalog.json`. Hours are Mon–Sat 7am–7pm, Sunday closed.
- Prices and service lengths are also in `catalog.json`. The server uses these, not the browser, so customers cannot change a price.
- Maintenance plans: customers tap Start plan, pick a day and time, and pay by card (Stripe subscription). See the Stripe plans section below.
- Two people booking the exact same slot in the same second could both get through. This is rare, and you would see both on your calendar.

## Stripe (pay now or after service)
1. Create a Stripe account (stripe.com), finish business verification and add your bank for payouts.
2. In Stripe, turn on Apple Pay / cards under Settings, Payment methods.
3. Developers, API keys: copy the **Secret key** (starts `sk_live_`; use `sk_test_` first to try it).
4. In Vercel, Project, Settings, Environment Variables, add `STRIPE_SECRET_KEY` (and optionally `PAY_LINK_SECRET`, any long random text). Redeploy.
5. In `catalog.json` set `"payment": { "stripeEnabled": true }` and push.
Pay-after-service links are in each calendar event's description; open or text it to the customer when the job is done.

## Maintenance plans (Stripe subscriptions + calendar)
Customers pick a start day and time; the same day repeats (weekly: every week, bi-weekly: every other week, monthly: same date 1 to 28). Days already held by another plan client are hidden because their repeating event is on your calendar.
1. Stripe Dashboard, Developers, Webhooks, Add endpoint. URL: `https://jmdetailsmiami.com/api/stripe-webhook`. Event: `checkout.session.completed`.
2. Copy the endpoint's **Signing secret** (`whsec_...`) and add it in Vercel as `STRIPE_WEBHOOK_SECRET`. Redeploy.
3. Plan buttons only show once that secret exists. When a customer pays, the webhook adds a repeating event (with phone, vehicle, address, Stripe subscription id) to the calendar.
To cancel a plan: cancel the subscription in Stripe and delete the repeating event from the calendar.
