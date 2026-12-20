const express = require("express");
const mongoose = require("mongoose");
const services = require("../config/services");
const Listing = require("../models/listing");
const ServiceRequest = require("../models/service-request");
const ExpressError = require("../utils/ExpressError");
const wrapAsync = require("../utils/wrapAsync");
const { browserKey, browserToken, rememberBrowser, newBrowserToken } = require("../utils/service-request-browser");
const { redirectWithFlash } = require("../utils/notices");

const router = express.Router();

async function findListing(id, filter, label) {
  if (id === undefined || id === "") return null;
  if (!mongoose.isObjectIdOrHexString(id)) throw new ExpressError(400, `Invalid ${label}.`);
  const listing = await Listing.findOne({ _id: id, ...filter });
  if (!listing) throw new ExpressError(404, `${label} not found.`);
  return listing;
}

const stayFilter = { $or: [{ type: "home" }, { type: { $exists: false } }] };

router.post("/requests/:requestId", wrapAsync(async (req, res) => {
  const { requestId } = req.params;
  const key = browserKey(browserToken(req));
  if (!key || !mongoose.isObjectIdOrHexString(requestId)) {
    throw new ExpressError(404, "Service request not found.");
  }

  const { action, message, returnTo } = req.body ?? {};
  const filter = { _id: requestId, browserKey: key };
  const options = { runValidators: true, projection: { category: 1, stay: 1 } };
  let request;
  let notice;

  if (action === "confirm" || action === "reject") {
    const confirming = action === "confirm";
    request = await ServiceRequest.findOneAndUpdate(
      { ...filter, status: "pending" },
      { $set: { status: confirming ? "confirmed" : "rejected" } }, options,
    );
    if (!request && await ServiceRequest.exists(filter)) {
      throw new ExpressError(409, "This service request has already been decided.");
    }
    notice = confirming ? "Request marked as confirmed." : "Request rejected.";
  } else if (action === "delete") {
    request = await ServiceRequest.findOneAndDelete(filter, { projection: options.projection });
    notice = "Request deleted.";
  } else if (action === "message") {
    if (typeof message !== "string" || !message.trim() || message.trim().length > 500) {
      throw new ExpressError(400, "Enter a message of up to 500 characters.");
    }
    request = await ServiceRequest.findOneAndUpdate(
      filter, { $push: { messages: { $each: [message.trim()], $slice: -20 } } }, options,
    );
    notice = "Message saved to your request.";
  } else {
    throw new ExpressError(400, "Choose a valid request action.");
  }

  if (!request) throw new ExpressError(404, "Service request not found.");
  const stayQuery = request.stay ? `?stay=${request.stay}` : "";
  const destination = returnTo === "stay" && request.stay
    ? `/listings/${request.stay}`
    : `/listings/services/${request.category}${stayQuery}`;
  return redirectWithFlash(req, res, destination, "success", notice);
}));

router.get("/:serviceKey", wrapAsync(async (req, res) => {
  const { serviceKey } = req.params;
  const service = services.get(serviceKey);
  if (!service) throw new ExpressError(404, "Service not found.");
  const [stay, offerings] = await Promise.all([
    findListing(req.query.stay, stayFilter, "Stay"),
    Listing.find({ type: "service", serviceCategory: serviceKey }),
  ]);
  const token = browserToken(req);
  if (!token) rememberBrowser(req, res, newBrowserToken());
  const key = browserKey(token);
  res.set("Cache-Control", "private, no-store");
  const serviceRequests = await ServiceRequest.recentForBrowser(key, {
    category: serviceKey, stay: stay?._id ?? null,
  });
  res.render("services/request", {
    category: "services", serviceKey, service, stay, offerings,
    selectedOffering: req.query.offering, serviceRequests,
  });
}));

router.post("/:serviceKey", wrapAsync(async (req, res) => {
  const { serviceKey } = req.params;
  const service = services.get(serviceKey);
  if (!service) throw new ExpressError(404, "Service not found.");
  const input = req.body?.request ?? {};
  const readText = (name, label, max, required = false) => {
    const raw = input[name];
    const value = typeof raw === "string" ? raw.trim() : "";
    if ((raw !== undefined && typeof raw !== "string") || (required && !value) || value.length > max) {
      throw new ExpressError(400, `Enter a valid value for ${label} (up to ${max} characters).`);
    }
    return value;
  };
  const option = input.option;
  if (!service.options.includes(option)) throw new ExpressError(400, "Choose an option for this service.");
  const scheduledFor = input.scheduledFor;
  if (typeof scheduledFor !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(scheduledFor) ||
      !Number.isFinite(Date.parse(`${scheduledFor}Z`)) ||
      new Date(`${scheduledFor}Z`).toISOString().slice(0, 16) !== scheduledFor) {
    throw new ExpressError(400, "Choose a valid date and time.");
  }
  const details = {};
  for (const { name, label, required } of service.fields) {
    const value = readText(name, label, 250, required);
    if (value) details[name] = value;
  }
  if (serviceKey === "transfers" && option !== "Car rental" && !details.destination) {
    throw new ExpressError(400, "Enter the transfer destination.");
  }
  if (serviceKey === "dining" && option !== "Table reservation" && !details.order) {
    throw new ExpressError(400, "Enter the menu items or amenities you want to request.");
  }

  const { guests } = input;
  if ((typeof guests !== "string" && typeof guests !== "number") || !/^\d{1,5}$/.test(String(guests)) || Number(guests) < 1 || Number(guests) > 10000) {
    throw new ExpressError(400, "Enter a guest count between 1 and 10,000.");
  }
  const [stay, offering] = await Promise.all([
    findListing(input.stay, stayFilter, "Stay"),
    findListing(input.offering, { type: "service", serviceCategory: serviceKey }, "Service listing"),
  ]);
  if (serviceKey === "events" && offering?.serviceCapacity && Number(guests) > offering.serviceCapacity) {
    throw new ExpressError(400, `This venue can accommodate up to ${offering.serviceCapacity} guests.`);
  }
  const token = browserToken(req) ?? newBrowserToken();
  await ServiceRequest.create({
    category: serviceKey, option, scheduledFor, guests: Number(guests), details,
    guestName: readText("guestName", "name", 100, true),
    email: readText("email", "email", 254, true),
    notes: readText("notes", "notes", 1000),
    stay: stay?._id, offering: offering?._id, browserKey: browserKey(token),
  });
  rememberBrowser(req, res, token);
  const query = stay ? `?stay=${stay.id}` : "";
  return redirectWithFlash(req, res, `/listings/services/${serviceKey}${query}`, "success",
    "Request submitted. Availability is pending confirmation.");
}));

module.exports = router;
