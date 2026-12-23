(() => {
  const key = "stayo.saved";
  const empty = document.getElementById("wishlistEmpty");
  const grid = empty && document.querySelector(".gallery");
  const status = document.getElementById("wishlistStatus");
  if (!grid && !document.querySelector(".heart[data-id]")) return;

  function readSaved() {
    try {
      const ids = JSON.parse(localStorage.getItem(key) || "[]");
      if (Array.isArray(ids)) return new Set(ids.filter(id => typeof id === "string" && /^[0-9a-f]{24}$/.test(id)));
    } catch { /* A blocked or invalid storage entry should not break browsing. */ }
    return new Set();
  }

  function updateHearts(saved) {
    for (const button of document.querySelectorAll(".heart[data-id]")) {
      const active = saved.has(button.dataset.id);
      button.setAttribute("aria-pressed", String(active));
      button.title = active ? "Remove from wishlist" : "Save to wishlist";
      button.setAttribute("aria-label", active
        ? "Remove " + button.dataset.title + " from wishlist"
        : "Save " + button.dataset.title + " to wishlist");
      button.firstElementChild.className = active ? "fa-solid fa-heart" : "fa-regular fa-heart";
    }
  }

  function updateGrid() {
    const hasCards = grid.childElementCount > 0;
    status.hidden = true;
    empty.hidden = hasCards;
    document.querySelector(".tools").classList.toggle("d-flex", hasCards);
    document.querySelector(".tools").classList.toggle("d-none", !hasCards);
    grid.dispatchEvent(new Event("wishlistchange"));
  }

  let pending;
  async function refresh() {
    const saved = readSaved();
    if (!grid) return updateHearts(saved);
    pending?.abort();
    if (!saved.size) {
      grid.replaceChildren();
      return updateGrid();
    }
    pending = new AbortController();
    try {
      const response = await fetch("/wishlist/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [...saved].reverse() }),
        signal: pending.signal,
      });
      if (!response.ok) throw new Error("Wishlist unavailable");
      grid.innerHTML = await response.text();
      updateHearts(saved);
      updateGrid();
    } catch (error) {
      if (error.name === "AbortError") return;
      empty.hidden = true;
      status.hidden = false;
      status.textContent = "Couldn’t load your wishlist. Refresh the page to try again.";
    }
  }

  document.addEventListener("click", event => {
    const button = event.target.closest(".heart[data-id]");
    if (!button) return;
    const saved = readSaved();
    const id = button.dataset.id;
    if (saved.has(id)) saved.delete(id);
    else saved.add(id);
    try {
      localStorage.setItem(key, JSON.stringify([...saved]));
    } catch {
      window.alert("Couldn’t save your wishlist. Please allow site storage and try again.");
      return;
    }
    if (grid) {
      pending?.abort();
      const card = button.closest(".col");
      const next = card.nextElementSibling || card.previousElementSibling;
      card.remove();
      updateGrid();
      (next?.querySelector(".heart") || empty.querySelector("a")).focus({ preventScroll: true });
    } else {
      updateHearts(saved);
    }
  });

  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) refresh();
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) refresh();
  });
  refresh();
})();
