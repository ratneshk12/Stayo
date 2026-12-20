module.exports = new Map([
  ["transfers", {
    title: "Airport & Local Transfers",
    icon: "fa-car-side",
    summary: "Arrange an airport pickup, local drop-off, or car rental.",
    options: ["Airport pickup", "Airport drop-off", "Local transfer", "Car rental"],
    fields: [
      { name: "pickup", label: "Pickup or rental collection location", required: true },
      { name: "destination", label: "Destination or rental return location" },
      { name: "flight", label: "Flight number" },
    ],
  }],
  ["dining", {
    title: "Dining & Table Reservations",
    icon: "fa-utensils",
    summary: "Browse published menus, reserve a table, or request in-room dining and amenities.",
    options: ["Table reservation", "In-room dining pre-order", "In-room amenities"],
    fields: [{ name: "order", label: "Menu items, amenities, or dietary requests" }],
  }],
  ["wellness", {
    title: "Spa, Wellness & Experiences",
    icon: "fa-spa",
    summary: "Request a spa treatment, gym or pool access, a day pass, or a local tour.",
    options: ["Spa treatment", "Gym access", "Pool access", "Day pass", "Local tour or activity"],
    fields: [{ name: "preference", label: "Preferred treatment, pass, or activity" }],
  }],
  ["events", {
    title: "Events, Banquets & Meeting Spaces",
    icon: "fa-calendar-days",
    summary: "Enquire about venues and packages for weddings, parties, conferences, and meetings.",
    options: ["Wedding", "Party", "Conference", "Corporate meeting"],
    fields: [{ name: "package", label: "Preferred package or room setup" }],
  }],
]);
