const ExpressError = require("./ExpressError");

function readReview(input) {
  const { rating, comment, description } = input ?? {};
  const text = comment ?? description;
  if ((typeof rating !== "string" && typeof rating !== "number") || !/^[1-5]$/.test(String(rating))) {
    throw new ExpressError(400, "Choose a rating from 1 to 5.");
  }
  if (typeof text !== "string" || !text.trim() || text.trim().length > 500) {
    throw new ExpressError(400, "Enter a comment of up to 500 characters.");
  }
  return { rating: Number(rating), comment: text.trim() };
}

module.exports = readReview;
