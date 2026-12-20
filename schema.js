const validateListing = require("./middleware/validateListing");
const readReview = require("./utils/readReview");
const ExpressError = require("./utils/ExpressError");

function readExperienceTitle(title) {
  if (typeof title !== "string" || !title.trim() || title.trim().length > 120) {
    throw new ExpressError(400, "Enter an experience name of up to 120 characters.");
  }
  return title.trim();
}

module.exports = { validateListing, readReview, readExperienceTitle };
