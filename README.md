# J Promise Vesture — Netlify Website

**Wear the promise legacy.**

This is the full codebase for the J Promise Vesture fashion website, ready to host on
[Netlify](https://www.netlify.com). It has:

- A premium noir-and-brass storefront (Clothing, Shoes, Accessories, More) with search and filters
- Product pages with photos/videos, prices in ₦, sizes and quantity
- **Buy on WhatsApp** buttons (plus a floating WhatsApp button) that open a chat to
  **+234 902 599 7183** with the item name, category, price, size, quantity and a link
  to the item's photo/video already filled in
- A password-protected **admin dashboard** at `/admin` to upload up to 6 photos/videos
  per piece, set prices/sizes/stock, and edit store settings
- A **Visit the Store** section with address, opening hours and a Get Directions button
  (add your address in the admin dashboard whenever you are ready)

No build step and no database to manage: the backend runs on Netlify Functions and
stores products, settings and uploaded media in Netlify Blobs, which works on the
Netlify free plan.

---

## Before you start

You need two secret values. **You choose them yourself — never share them with anyone,
and never put them in the code or on GitHub:**

| Variable | What it is |
| --- | --- |
| `ADMIN_PASSWORD` | The password you will type to log in at `/admin`. Pick a strong one only you know. |
| `ADMIN_SECRET` | A long random string (at least 32 characters) used to sign your login session. You never type this anywhere; just invent a long jumble of letters, numbers and symbols. |

If these are not set, the shop still shows, but admin login will refuse with a setup
message. That is on purpose — there is no default password.

---

## Option A (recommended): Deploy from GitHub

This is the easiest reliable route, and future updates deploy automatically.

1. **Put the code on GitHub**
   - Create a free account at [github.com](https://github.com) if you don't have one.
   - Create a new repository, e.g. `j-promise-vesture` (Private is fine).
   - Upload all the files from this project folder into the repository
     (GitHub's "uploading an existing file" link works; keep the folder structure:
     `dist/`, `netlify/`, `netlify.toml`, `package.json`, etc. at the top level).
   - Do **not** upload any file containing your real password. There isn't one in this
     project — passwords live only in Netlify (next step).
2. **Create the Netlify site**
   - Sign up / log in at [netlify.com](https://www.netlify.com).
   - Click **Add new site → Import an existing project → GitHub**, and pick your
     `j-promise-vesture` repository.
   - Netlify reads `netlify.toml` automatically: publish directory `dist`,
     functions directory `netlify/functions`, no build command. Leave the defaults
     and click **Deploy**.
3. **Set your environment variables**
   - In your new site: **Site configuration → Environment variables → Add a variable**.
   - Add `ADMIN_PASSWORD` = your chosen admin password.
   - Add `ADMIN_SECRET` = your long random string (32+ characters).
   - Apply them to **All scopes / Production** (the defaults are fine).
4. **Redeploy so the variables take effect**
   - Go to **Deploys → Trigger deploy → Deploy site**.
   - When it finishes, open your site URL (something like
     `https://j-promise-vesture.netlify.app`). You can rename the site under
     **Site configuration → Site details → Change site name**.
5. **Log in to the admin dashboard**
   - Go to `https://your-site.netlify.app/admin`
   - Enter your `ADMIN_PASSWORD`. Add your first piece — it appears in the gallery
     immediately.

> **Why not drag-and-drop?** Netlify's drag-and-drop deploy may not install
> dependencies or build the backend functions, so the admin dashboard and uploads
> would not work. Use the GitHub route above (or the CLI route below).

## Option B: Deploy with the Netlify CLI

If you are comfortable with a terminal:

```bash
npm install -g netlify-cli
cd j-promise-vesture-netlify
netlify login
netlify init          # create/link a site
netlify env:set ADMIN_PASSWORD "your-strong-password"
netlify env:set ADMIN_SECRET "your-long-random-string-32-plus-chars"
netlify deploy --prod
```

To run it on your own computer first: `netlify dev` (it simulates Functions and
Blobs locally; set the two variables in a local `.env` file — see `.env.example`).

---

## Add your own domain (e.g. jpromisevesture.com)

1. Buy the domain from any registrar, or in Netlify under **Domains**.
2. In your site: **Domain management → Add a domain**, enter your domain.
3. Netlify shows the DNS records to set at your registrar (or you can delegate DNS
   to Netlify). HTTPS/SSL is automatic and free once DNS points to Netlify.
4. Custom domains work on Netlify's free plan.

---

## Using the admin dashboard (`/admin`)

- **Add a piece:** name, price, category (Clothing / Shoes / Accessories / More),
  sizes (comma separated, e.g. `S, M, L` or `42, 43, 44`), stock (optional),
  "Featured" flag, description, and up to **6 photos/videos**. The first one is the
  cover. Each file must be an image/video **under 4.5 MB** — compress photos and use
  short video clips; this is a Netlify Functions upload limit.
- **Edit / Delete:** use the buttons in "Your pieces". Deleting a piece also deletes
  its photos/videos.
- **Store settings:** WhatsApp number (with country code), currency symbol (default
  ₦), store address, opening hours, and an optional Google Maps link. Once you save
  an address, the Visit the Store section shows it with a **Get Directions** button
  (using your Maps link if provided, otherwise directions to the address).
- **WhatsApp orders:** when a customer taps *Buy on WhatsApp*, WhatsApp opens a chat
  to your number with the item, price, size, quantity and a link to the item's
  photo/video prefilled. (WhatsApp links can only prefill text, so the photo travels
  as a link you can tap to view.)

## Changing your admin password

Update `ADMIN_PASSWORD` in **Site configuration → Environment variables**, then
**Deploys → Trigger deploy**. To log out all existing admin sessions, also change
`ADMIN_SECRET` to a new random string and redeploy.

---

## Project structure

```
dist/
  index.html          storefront
  admin.html          admin dashboard (at /admin)
  css/styles.css      storefront design (noir & brass)
  css/admin.css       admin styles
  js/app.js           gallery, search/filters, product modal, WhatsApp links
  js/admin.js         login, product CRUD, uploads, settings
netlify/functions/
  api.mjs             backend API (auth, products, settings, media) on Netlify Blobs
netlify.toml          publish/functions config, /api redirects, security headers
package.json          one dependency: @netlify/blobs
```

## Security notes

- Admin password and session secret exist **only** as Netlify environment variables.
- Login sets a signed, `HttpOnly`, `Secure`, `SameSite=Strict` session cookie;
  every admin/write endpoint checks it, and uploads are type- and size-validated
  (including file-content sniffing).
- The gallery starts empty on purpose — no sample products. Add your real pieces
  from `/admin`.
