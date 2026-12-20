# <img src="public/images/stayo.svg" alt="" width="31" height="31"> Stayo

Stayo is a vacation rental app where guests can explore homes, share local experiences and request services for a stay. For example, a guest can open a cottage listing, request an airport pickup and return to the same page to check the request.

**In development** · Node.js · Express · MongoDB · Mongoose · EJS · Bootstrap

## What you can do

- **Manage listings.** Create, edit and delete homes with a photo URL, location and nightly price in rupees. Switch between homes, experiences and services.
- **Share experiences.** Publish an experience with a title and a first review. Rate a listing from 1 to 5 and attach a JPEG, PNG or WebP photo up to 5 MB.
- **Request services.** Choose transfers, dining, wellness or events. Each form asks for details specific to that service, such as a pickup location for a transfer.
- **Track requests.** Save a message, confirm or reject a pending request, or remove it. Requests and review deletion controls are tied to the browser that submitted them.

The app is a local demo. Account authentication is still in progress. Service requests stay in the app and do not create reservations with outside providers.

## Run locally

Install [Node.js](https://nodejs.org/) 22 or newer and start [MongoDB Community Server](https://www.mongodb.com/try/download/community) on port 27017.

```sh
git clone https://github.com/ratneshk12/Stayo.git
cd Stayo
npm ci
npm run dev
```

Open [localhost:3000/listings](http://localhost:3000/listings). Choose **Become a host** to publish your first home, or load the sample listings below.

### Try the sample data

The app uses the local `stayo` database by default. To keep demo data separate, stop the server and set `STAYO_DB_NAME=stayo_demo` in the project’s `.env` file.

> [!WARNING]
> The seed script deletes all listings in the selected database before inserting 30 sample homes. Use a disposable database.

```sh
node init/index.js
npm run dev
```

Open **Cozy Beachfront Cottage** and select **Add services to this stay**. Choose **Airport & Local Transfers**, submit a pickup request with sample details, then return to the cottage in the same browser to see its status.

## How it works

| Area | Implementation |
| --- | --- |
| [Listings](routes/listing.js) | Express routes validate form input and render EJS pages. A [Mongoose hook](models/listing.js) removes linked reviews and service requests when a listing is deleted. |
| [Reviews](routes/review.js) | Nested routes return reviews as JSON and serve photos separately so the review list does not include image bytes. |
| [Services](routes/services.js) | [Service definitions](config/services.js) specify the options and fields for each category. The server checks event capacity before saving a request. |
| [Sessions](config/session.js) | MongoDB stores sessions. Flash messages show the result of an action after a redirect. |

## Configuration and tests

Keep local settings in `.env` at the project root. `STAYO_DB_NAME` selects the database. Use private, independently generated values for `COOKIE_SECRET` and `SESSION_SECRET`. Keep signing keys out of version control.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Restart the server automatically when source files change. |
| `npm start` | Start the app with Node.js. |
| `npm test` | Run the Node.js test suite with local MongoDB running. |

The [route tests](test/routes.test.js) create a temporary database and check listing changes, review ownership, photo handling, service requests and flash messages.
