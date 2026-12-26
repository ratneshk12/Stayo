# <img src="public/images/stayo-icon.svg" alt="" width="31" height="31"> Stayo

Stayo is a vacation rental app where guests can explore homes, share local experiences and request services for a stay. For example, a guest can open a cottage listing, request an airport pickup and return to the same page to check the request.

**In development** · Node.js · Express · MongoDB · Mongoose · EJS · Bootstrap

## What you can do

- **Browse or sign up.** Anyone can explore homes, experiences and services. Sign in to publish a listing or write a review.
- **Manage your listings.** Add a photo URL, location and nightly price in rupees. Only the owner can edit or delete a listing. Only the author can delete an individual review.
- **Share experiences.** Publish an experience with a title and a first review. Rate a listing from 1 to 5 and attach a JPEG, PNG or WebP photo up to 5 MB.
- **Request services.** Choose transfers, dining, wellness or events. Each form asks for details specific to that service, such as a pickup location for a transfer.
- **Track requests.** Save a message, confirm or reject a pending request, or remove it.
- **Message a host.** Open a listing and choose **Message host**. Use **Messages** to read replies, see unread counts and reopen conversations.

The app is a local demo. Service requests stay in the app and do not create reservations with outside providers.

## Run locally

Install [Node.js](https://nodejs.org/) 22 or newer and start [MongoDB Community Server](https://www.mongodb.com/try/download/community) on port 27017.

```sh
git clone https://github.com/ratneshk12/Stayo.git
cd Stayo
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000/). Choose **Become a host** to publish your first home, or load the sample listings below.

### Try authentication and permissions

1. Open [Sign up](http://localhost:3000/signup). Enter your email and choose a password of 15–128 characters. Optionally add a phone number for password login. Indian numbers work with or without +91. Include the country code for other countries. Phone numbers are checked for format only. Signup signs you in automatically.
2. Publish a listing. Use the account menu to log out. Guests can still see the listing. A different account can review it, but only your account can edit or delete it.
3. [Log in](http://localhost:3000/login) with your registered phone number or email and password. Both use the same field. Stayo displays +91 for local numbers. Include the country code for other countries. Select **Remember me** for a seven-day cookie. Otherwise the app uses a browser-session cookie. A protected page such as **Become a host** opens again after you sign in.
4. Choose [Forgot password?](http://localhost:3000/forgot-password) to receive a single-use link by email. Open it within 15 minutes and enter your new password twice. A successful reset ends previous sessions. Log in again with your new password.

For a local test account, run `npm run demo-user` in a second terminal. Each run creates a regular user in the configured local database and prints a new email and password once. The command is disabled in production. There is no public demo account endpoint.

Listings and reviews created before accounts were introduced remain visible. Records without an owner or author cannot be claimed, edited or deleted through the account controls.

### Enable Google sign-in and password reset emails

Google sign-in and password recovery can be configured independently. On Windows, use `npm run setup-auth` or add these settings to the existing local `.env` file, keeping the database settings. Restart the server after editing.

```dotenv
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_CALLBACK_URL=http://localhost:3000/auth/google/callback
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
SMTP_FROM=
```

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), create a Web application client. Register the exact callback URL above as an authorized redirect URI. Add your testing account to the audience if needed. Use the same hostname throughout login. Production requires the application's HTTPS callback URL. See [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect).
2. For Gmail, set `SMTP_USER` to the sender address and `SMTP_PASS` to a dedicated [App Password](https://support.google.com/accounts/answer/185833). Leave `SMTP_FROM` empty to use the same address. Other providers need their own SMTP host and approved sender address in `SMTP_FROM`. Use port 587 for STARTTLS or 465 for implicit TLS. See [Nodemailer SMTP](https://nodemailer.com/smtp). Never commit these values.
   Run `npm run check-auth` to inspect the callback and verify SMTP login without sending email. Verify Google sign-in in the browser.
3. Set `APP_URL` to the public HTTPS origin of your deployed site for reset emails. By default Stayo uses the Vercel production domain when available or the local server address in development.

The [provider configuration](config/authProviders.js) handles Google and SMTP. Existing members can sign in and choose **Link Google account** in the account menu. The [Google routes](routes/passwordless.js) require a matching email for linking. [Password recovery](routes/passwordReset.js) is available for password accounts and previously verified email-only accounts. Google-only accounts continue to use Google. Tests simulate mail delivery.

### Try the sample data

The app uses the local `stayo` database by default. To keep demo data separate, stop the server and set `STAYO_DB_NAME=stayo_demo` in the project’s `.env` file.

> [!WARNING]
> The seed script deletes all listings in the selected database before inserting 30 sample homes. Use a disposable database.

```sh
node init/index.js
npm run dev
```

Open **Cozy Beachfront Cottage** and select **Add services to this stay**. Choose **Airport & Local Transfers**, submit a pickup request with sample details, then return to the cottage in the same browser to see its status.

### Try both sides of a chat

1. Sign in and publish a listing. Your account receives messages for that listing.
2. Open the same listing in a different browser profile or a private window. Choose **Message host**, write a message and send it.
3. Open **Messages** in the original profile to reply. Both windows show updates while open.

For older local listings without a host, run `npm run host-inbox` in a second terminal while the app is running. Open the private link in a separate signed-out browser profile. It works once within five minutes and opens the shared demo host inbox for those listings. This option is limited to local development.

Messages and service requests created while signed in follow your account across sessions. Guest messages and requests stay separate. To see them again, sign out in the same browser profile. Clearing cookies can disconnect you from guest data. The wishlist stays in the browser.

## How it works

| Area | Implementation |
| --- | --- |
| [User model](models/user.js) | MongoDB stores a unique username and email, a random salt and a derived hash. `passport-local-mongoose` uses [PBKDF2-HMAC-SHA256 with 600,000 iterations](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2). Passwords are never stored as plaintext. |
| [Authentication](config/passport.js) | Passport's local strategy checks credentials. [Passport sessions](https://www.passportjs.org/concepts/authentication/sessions/) store the user ID and session version. Each request checks the version against the current account. |
| [Account routes](routes/users.js) | GET renders the [signup and login forms](views/users). POST registers or signs in the user. POST `/logout` ends the authenticated session. The [demo script](scripts/demo-user.js) uses the same registration method. |
| [Authorization](middleware/auth.js) | Login and owner checks protect listing changes. Review deletion also checks the author ID in the database. |
| [Listings](routes/listing.js) | Express routes validate form input and render EJS pages. A [Mongoose hook](models/listing.js) removes linked reviews and service requests when a listing is deleted. |
| [Reviews](routes/review.js) | Nested routes return reviews as JSON and serve photos separately so the review list does not include image bytes. |
| [Services](routes/services.js) | [Service definitions](config/services.js) specify the options and fields for each category. The server checks event capacity before saving a request. |
| [Sessions](config/session.js) | MongoDB stores sessions. Flash messages show the result of an action after a redirect. |
| [Messages](routes/messages.js) | Each guest has a separate conversation per listing. Server-sent events trigger updates, with polling as a fallback. |

## Configuration and tests

Keep local settings in `.env` at the project root. `STAYO_DB_NAME` selects the database. Use private, independently generated values for `COOKIE_SECRET` and `SESSION_SECRET`. Keep signing keys out of version control.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Restart the server automatically when source files change. |
| `npm start` | Start the app with Node.js. |
| `npm run demo-user` | Create one regular local account for testing. |
| `npm test` | Run the Node.js test suite with local MongoDB running. |

The [authentication tests](test/auth.test.js), [route tests](test/routes.test.js) and [chat tests](test/messages.test.js) use temporary databases. They check password storage, session changes, owner permissions, photos, service requests, flash messages and private conversations.
