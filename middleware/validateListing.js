const Listing = require("../models/listing");
const ExpressError = require("../utils/ExpressError");
const wrapAsync = require("../utils/wrapAsync");
const services = require("../config/services");

module.exports = wrapAsync(async (req, res, next) => {
  const input = req.body?.listing;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return next(new ExpressError(400, "Please enter the listing details."));
  }

  const data = {};
  if (req.method === "POST" && input.type !== undefined) {
    if (!["home", "service"].includes(input.type)) {
      throw new ExpressError(400, "Please choose a valid listing type.");
    }
    data.type = input.type;
  }
  if (data.type === "service" || (req.method === "PUT" && input.serviceCategory !== undefined)) {
    if (!services.has(input.serviceCategory)) throw new ExpressError(400, "Choose a service category.");
    data.serviceCategory = input.serviceCategory;
    if (input.serviceCategory === "events") {
      if (typeof input.serviceCapacity !== "string" && typeof input.serviceCapacity !== "number") {
        throw new ExpressError(400, "Enter the venue capacity.");
      }
      data.serviceCapacity = Number(input.serviceCapacity);
      if (typeof input.servicePackage !== "string" || !input.servicePackage.trim()) {
        throw new ExpressError(400, "Enter the venue package details.");
      }
      data.servicePackage = input.servicePackage;
    }
  }
  for (const field of ["title", "description", "location", "country", "image"]) {
    const value = input[field];
    if (value !== undefined && typeof value !== "string") {
      return next(new ExpressError(400, `Please enter text for ${field}.`));
    }
    data[field] = value?.trim();
  }

  const price = input.price;
  if (typeof price === "number" || (typeof price === "string" && price.trim())) {
    data.price = Number(price);
  }

  const listing = new Listing(data);
  await listing.validate();

  res.locals.validatedListing = listing;
  next();
});
