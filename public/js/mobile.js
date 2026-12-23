(() => {
  const $ = selector => document.querySelector(selector);
  const mobile = matchMedia("(max-width:767.98px)");
  const menu = $("#wlUserMenu");
  const home = menu.parentElement;
  const grid = $(".gallery");
  const form = $("#mobileSearch");
  const dialog = $("#priceDialog");
  const query = new URLSearchParams(location.search);
  const search = form.elements.q;
  search.value = query.get("q") || "";
  const max = dialog.querySelector("input");
  max.value = query.get("max") || "";
  function placeMenu() {
    (mobile.matches ? $("#stSide") : home).append(menu);
  }
  mobile.addEventListener("change", placeMenu);
  placeMenu();

  function update() {
    if (!grid) return;
    const cards = [...grid.children];
    $("#filter").classList.toggle("on", !!max.value);
    const term = search.value.trim().toLowerCase();
    for (const card of cards) {
      card.hidden = (max.value && +card.dataset.price > +max.value) ||
        !card.textContent.toLowerCase().includes(term);
    }
    $("#emptyResults").hidden = !cards.length || cards.some(c => !c.hidden);
  }
  grid?.addEventListener("wishlistchange", update);
  update();
  search.addEventListener("input", update);
  if (grid) form.addEventListener("submit", event => {
    event.preventDefault();
    search.blur();
    window.scrollTo(0,0);
  });
  $("#filter").onclick = () => dialog.showModal();
  dialog.querySelector("form").onsubmit = () => {
    if (!grid) {
      const params = new URLSearchParams(new FormData(form));
      if (max.value) params.set("max", max.value);
      location.href = "/listings?" + params;
    } else update();
  };
  $("#toggle")?.addEventListener("click", function () {
    const list = grid.classList.toggle("list");
    this.setAttribute("aria-pressed", list);
    this.firstElementChild.className = list ? "fa-solid fa-grip" : "fa-solid fa-list";
  });
  let direction = 0;
  $("#priceSort")?.addEventListener("click", function () {
    direction = direction === 1 ? -1 : 1;
    this.classList.add("on");
    this.firstElementChild.className = direction === 1 ? "fa-solid fa-arrow-down-short-wide" : "fa-solid fa-arrow-down-wide-short";
    grid.append(...[...grid.children].sort((a,b) => direction * (a.dataset.price - b.dataset.price)));
  });
})();
