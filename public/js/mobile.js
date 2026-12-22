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
  const wishlist = $('#stSide a[href="/wishlist"]');
  const cards = grid ? [...grid.children] : [];
  const saved = new Set();
  try {
    for (const id of JSON.parse(localStorage.getItem("stayo.saved") || "[]")) saved.add(id);
  } catch {}
  function update() {
    (mobile.matches ? $("#stSide") : home).append(menu);
    wishlist.href = mobile.matches ? "/listings?saved=1" : "/wishlist";
    if (!grid) return;
    const onlySaved = query.has("saved");
    if (onlySaved) {
      $(".sectionHead h3").textContent = "Wishlist";
      document.title = "Wishlist";
      wishlist.classList.add("active");
      $("#stSide a").classList.remove("active");
    }
    $("#filter").classList.toggle("on", !!max.value);
    const term = search.value.trim().toLowerCase();
    for (const card of cards) {
      const heart = card.querySelector(".heart");
      const liked = saved.has(heart.dataset.id);
      heart.setAttribute("aria-pressed", liked);
      heart.firstElementChild.className = liked ? "fa-solid fa-heart" : "fa-regular fa-heart";
      card.hidden = (onlySaved && !liked) || (max.value && +card.dataset.price > +max.value) ||
        !card.textContent.toLowerCase().includes(term);
    }
    $("#emptyResults").hidden = !cards.length || cards.some(c => !c.hidden);
  }
  mobile.addEventListener("change", update);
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
  grid?.addEventListener("click", event => {
    const heart = event.target.closest(".heart");
    if (!heart) return;
    const id = heart.dataset.id;
    if (saved.has(id)) saved.delete(id);
    else saved.add(id);
    try { localStorage.setItem("stayo.saved", JSON.stringify([...saved])); } catch {}
    update();
  });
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
    grid.append(...cards.sort((a,b) => direction * (a.dataset.price - b.dataset.price)));
  });
})();
