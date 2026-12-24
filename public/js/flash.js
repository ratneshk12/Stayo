const flashes = document.querySelector(".stayo-flashes");
if (flashes) {
  requestAnimationFrame(() => setTimeout(() => flashes.remove(), 1000));
}
