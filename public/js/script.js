document.querySelectorAll("#stSide a").forEach((link) => {
  if (link.pathname === location.pathname) {
    link.classList.add("active");
    link.setAttribute("aria-current", "page");
  }
});

document.querySelectorAll("[data-confirm-delete]").forEach((form) => {
  form.addEventListener("submit", (event) => {
    if (!window.confirm(form.dataset.confirmDelete)) event.preventDefault();
  });
});

document.querySelectorAll("[data-request-actions]").forEach((form) => {
  form.addEventListener("submit", (event) => {
    if (event.submitter?.value === "delete" && !window.confirm("Delete this service request and its messages?")) {
      event.preventDefault();
    }
  });
});

const serviceCategory = document.getElementById("listing-service-category");
const eventFields = document.getElementById("listing-event-fields");
if (serviceCategory && eventFields) {
  const fields = eventFields.querySelectorAll("input, textarea");
  const syncEventFields = () => {
    const isEvent = serviceCategory.value === "events";
    eventFields.hidden = !isEvent;
    fields.forEach((field) => {
      field.disabled = !isEvent;
      field.required = isEvent;
    });
  };
  syncEventFields();
  serviceCategory.addEventListener("change", syncEventFields);
}

const serviceOption = document.getElementById("service-option");
if (serviceOption) {
  const destination = document.getElementById("service-destination");
  const order = document.getElementById("service-order");
  const syncRequestFields = () => {
    if (destination) destination.required = Boolean(serviceOption.value) && serviceOption.value !== "Car rental";
    if (order) order.required = Boolean(serviceOption.value) && serviceOption.value !== "Table reservation";
  };
  syncRequestFields();
  serviceOption.addEventListener("change", syncRequestFields);
}

document.querySelectorAll(".needs-validation").forEach((form) => {
  form.noValidate = true;
  const fields = form.querySelectorAll("input:not([type=hidden]), textarea");

  const validateField = (field) => {
    const value = field.value.trim();
    field.setCustomValidity("");
    if (field.required && !value && field.value) {
      field.setCustomValidity("This field is required.");
    } else if (field.type === "url" && value && !/^https?:\/\//i.test(value)) {
      field.setCustomValidity("Enter a URL starting with http:// or https://.");
    }
  };

  fields.forEach((field) => field.addEventListener("input", () => validateField(field)));
  form.addEventListener("submit", (event) => {
    fields.forEach(validateField);
    form.classList.add("was-validated");
    if (!form.checkValidity()) {
      event.preventDefault();
      form.querySelector(":invalid")?.focus();
    }
  });
});

(() => {
  const wlHeader = document.getElementById("wlHeader");
  const categoryTabs = document.getElementById("wlCategoryTabs");
  const selectedTab = categoryTabs?.querySelector(".wl-tab.active");
  const activeTab = selectedTab?.dataset.tab || "all";

  // Keep normal link navigation. On the destination page, slide from the previous category.
  const pill = selectedTab?.querySelector(".wl-tab-pill");
  if (pill?.animate && location.pathname === "/listings" && document.referrer &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const from = new URL(document.referrer);
    const previousCategory = from.pathname === "/listings" ? from.searchParams.get("category") : null;
    const previousTab = [...categoryTabs.querySelectorAll(".wl-tab")]
      .find(tab => tab.dataset.tab === (previousCategory || "all"));
    if (from.origin === location.origin && previousTab && previousTab !== selectedTab) {
      selectedTab.animate({ color: ["#6b6265", "#fff"] }, { duration: 240 });
      previousTab.animate({ color: ["#fff", "#6b6265"] }, { duration: 120 });
      pill.animate([
        { transform: `translateX(${previousTab.offsetLeft - selectedTab.offsetLeft}px)`, width: `${previousTab.offsetWidth}px` },
        { transform: "translateX(0)", width: `${selectedTab.offsetWidth}px` },
      ], { duration: 450, easing: "cubic-bezier(.34, 1.56, .64, 1)" });
    }
  }

  const whereInput = document.getElementById("wl-where");
  const whenInput = document.getElementById("wl-when");
  const whoInput = document.getElementById("wl-who");
  const whoLabel = document.getElementById("wlWhoLabel");

  const dateSeg = document.getElementById("wlDateSeg");
  const datePopover = document.getElementById("wlDatePopover");
  const checkInInput = document.getElementById("wlCheckIn");
  const checkOutInput = document.getElementById("wlCheckOut");
  const applyDatesBtn = document.getElementById("wlApplyDatesBtn");
  const clearDatesBtn = document.getElementById("wlClearDatesBtn");

  const guestSeg = document.getElementById("wlGuestSeg");
  const guestPopover = document.getElementById("wlGuestPopover");
  const adultsCountEl = document.getElementById("wlAdultsCount");
  const childrenCountEl = document.getElementById("wlChildrenCount");

  const userMenuBtn = document.getElementById("wlUserMenuBtn");
  const userDropdown = document.getElementById("wlUserDropdown");

  const authModal = document.getElementById("wlAuthModal");
  const openAuthModalBtn = document.getElementById("wlOpenAuthModal");
  const closeAuthModalBtn = document.getElementById("wlCloseAuthModal");

  const searchInputs = [whereInput, whenInput, whoInput].filter(Boolean);

  let isCompact = false;
  let adults = 0;
  let children = 0;

  const hasValue = (input) => Boolean(input && input.value.trim().length > 0);

  const setUserMenu = (open) => {
    userDropdown?.classList.toggle("d-none", !open);
    userMenuBtn?.setAttribute("aria-expanded", String(open));
    if (open) {
      datePopover?.classList.add("d-none");
      guestPopover?.classList.add("d-none");
    }
  };

  const syncInputState = (input) => {
    if (!input) return;
    const filled = hasValue(input);
    input.dataset.filled = filled ? "true" : "false";
    input.classList.toggle("has-value", filled);
  };

  // Location, Date, Guest manual typing & lock
  searchInputs.forEach((input) => {
    syncInputState(input);

    input.addEventListener("input", () => {
      syncInputState(input);
    });

    input.addEventListener("blur", () => {
      const trimmed = input.value.trim();
      if (!trimmed) {
        input.value = "";
        syncInputState(input);
        return;
      }

      if (input === whoInput && activeTab !== "services" && /^\d+$/.test(trimmed)) {
        const count = Number(trimmed);
        adults = count;
        children = 0;
        if (adultsCountEl) adultsCountEl.textContent = String(adults);
        if (childrenCountEl) childrenCountEl.textContent = "0";
        input.value = `${count} ${count === 1 ? "guest" : "guests"}`;
      } else {
        input.value = trimmed;
      }

      syncInputState(input);
    });
  });

  // Dates Picker Logic
  const formatShortDate = (isoStr) => {
    if (!isoStr) return "";
    const date = new Date(`${isoStr}T00:00:00`);
    if (Number.isNaN(date.getTime())) return isoStr;
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  };

  const syncDatesToInput = () => {
    if (!whenInput) return;
    const start = checkInInput?.value || "";
    const end = checkOutInput?.value || "";

    if (start && end) {
      whenInput.value = `${formatShortDate(start)} - ${formatShortDate(end)}`;
    } else if (start) {
      whenInput.value = formatShortDate(start);
    } else if (end) {
      whenInput.value = formatShortDate(end);
    }

    syncInputState(whenInput);
  };

  if (whenInput && datePopover) {
    whenInput.addEventListener("focus", () => {
      guestPopover?.classList.add("d-none");
      setUserMenu(false);
      datePopover.classList.remove("d-none");
    });

    checkInInput?.addEventListener("change", syncDatesToInput);
    checkOutInput?.addEventListener("change", syncDatesToInput);

    applyDatesBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      syncDatesToInput();
      datePopover.classList.add("d-none");
    });

    clearDatesBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      if (checkInInput) checkInInput.value = "";
      if (checkOutInput) checkOutInput.value = "";
      whenInput.value = "";
      syncInputState(whenInput);
      datePopover.classList.add("d-none");
    });
  }

  // Guests Counter Logic
  const syncGuestsToInput = () => {
    const total = adults + children;
    if (adultsCountEl) adultsCountEl.textContent = String(adults);
    if (childrenCountEl) childrenCountEl.textContent = String(children);

    guestPopover?.querySelectorAll(".wl-qty-btn").forEach((btn) => {
      const type = btn.dataset.guestType;
      const delta = Number(btn.dataset.delta);
      if (delta < 0) {
        btn.disabled = type === "adults" ? adults <= 0 : children <= 0;
      }
    });

    if (whoInput) {
      if (total > 0) {
        whoInput.value = `${total} ${total === 1 ? "guest" : "guests"}`;
      } else if (!whoInput.value.trim()) {
        whoInput.value = "";
      }
      syncInputState(whoInput);
    }
  };

  if (whoInput && guestPopover) {
    whoInput.addEventListener("focus", () => {
      if (activeTab !== "services") {
        datePopover?.classList.add("d-none");
        setUserMenu(false);
        guestPopover.classList.remove("d-none");
      }
    });

    whoInput.addEventListener("input", () => {
      const raw = whoInput.value.trim();
      if (/^\d+$/.test(raw)) {
        adults = Math.max(0, Number(raw));
        children = 0;
        if (adultsCountEl) adultsCountEl.textContent = String(adults);
        if (childrenCountEl) childrenCountEl.textContent = "0";
      }
      syncInputState(whoInput);
    });

    guestPopover.querySelectorAll(".wl-qty-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const type = btn.dataset.guestType;
        const delta = Number(btn.dataset.delta);
        if (type === "adults") {
          adults = Math.max(0, adults + delta);
        } else if (type === "children") {
          children = Math.max(0, children + delta);
        }
        syncGuestsToInput();
      });
    });
  }

  syncGuestsToInput();

  // Placeholders & Scroll Shrink/Expand
  const refreshPlaceholders = () => {
    if (whereInput && !hasValue(whereInput)) {
      const topPlaceholder =
        activeTab === "experiences"
          ? "Search by city or landmark"
          : "Search destinations";
      whereInput.dataset.topPlaceholder = topPlaceholder;
      whereInput.placeholder = isCompact
        ? (whereInput.dataset.compactPlaceholder || "Anywhere")
        : topPlaceholder;
    }

    if (whenInput && !hasValue(whenInput)) {
      const topPlaceholder = whenInput.dataset.topPlaceholder || "Pick your dates";
      whenInput.placeholder = isCompact
        ? (whenInput.dataset.compactPlaceholder || "Anytime")
        : topPlaceholder;
    }

    if (whoInput && !hasValue(whoInput)) {
      const isServices = activeTab === "services";
      if (whoLabel) {
        whoLabel.textContent = isServices ? "Type of service" : "With";
      }
      whoInput.name = isServices ? "serviceType" : "guests";
      const topPlaceholder = isServices ? "Add service" : "Friends or family";
      whoInput.dataset.topPlaceholder = topPlaceholder;
      whoInput.placeholder = isCompact
        ? (isServices ? "Add service" : whoInput.dataset.compactPlaceholder)
        : topPlaceholder;
    }
  };

  let anchorTimer;
  const setCompactState = (nextCompact) => {
    if (nextCompact === isCompact) return;
    // Keep the browser from scrolling the page back across the threshold
    // while the sticky header changes height.
    const root = document.documentElement;
    root.classList.add("wl-header-resizing");
    clearTimeout(anchorTimer);
    anchorTimer = setTimeout(() => root.classList.remove("wl-header-resizing"), 500);
    isCompact = nextCompact;
    wlHeader?.classList.toggle("wl-scrolled", isCompact);

    refreshPlaceholders();
  };

  let ticking = false;
  window.addEventListener(
    "scroll",
    () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const y = window.scrollY;
          const scrollRange = document.documentElement.scrollHeight - window.innerHeight;
          const canShrink = scrollRange > (wlHeader?.offsetHeight || 0);
          const nextState = isCompact ? y > 20 : y > 70 && canShrink;
          setCompactState(nextState);
          ticking = false;
        });
        ticking = true;
      }
    },
    { passive: true }
  );

  refreshPlaceholders();

  const searchForm = document.getElementById("wlSearchForm");
  const glide = searchForm?.querySelector(".wl-glide");
  if (glide && whereInput) {
    let hovered = null;
    const highlight = (segment) => {
      if (!segment?.offsetWidth) {
        glide.style.opacity = 0;
        return;
      }
      glide.style.width = segment.offsetWidth + "px";
      glide.style.height = segment.offsetHeight + "px";
      glide.style.transform = "translate(" + segment.offsetLeft + "px," + segment.offsetTop + "px)";
      glide.style.opacity = 1;
    };
    const restore = () => highlight(hovered || searchForm.querySelector(".wl-search-seg:focus-within"));
    for (const segment of searchForm.querySelectorAll(".wl-search-seg")) {
      segment.addEventListener("mouseenter", () => {
        hovered = segment;
        highlight(segment);
      });
      segment.addEventListener("mouseleave", () => {
        hovered = null;
        restore();
      });
      segment.addEventListener("focusin", () => highlight(segment));
      segment.addEventListener("click", event => {
        if (!event.target.closest(".wl-popover, input, label")) segment.querySelector(".wl-search-input").focus();
      });
    }
    searchForm.addEventListener("focusout", () => requestAnimationFrame(restore));
    window.addEventListener("resize", restore);
    window.addEventListener("scroll", () => highlight(null), { passive: true });
    whereInput.addEventListener("focus", refreshPlaceholders);

    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const ideas = ["Goa ka beach villa", "Manali ki pahadi cottage", "Udaipur lake view", "Mumbai city flat"];
    let index = 0, length = 0, direction = 1;
    let timer;
    function typeIdea() {
      if (!isCompact && !whereInput.value && document.activeElement !== whereInput && !document.hidden) {
        length += direction;
        whereInput.placeholder = ideas[index].slice(0, length) || " ";
        if (length === ideas[index].length) direction = -1;
        if (!length) {
          direction = 1;
          index = (index + 1) % ideas.length;
        }
        timer = setTimeout(typeIdea, length === ideas[index].length ? 1600 : 70);
      } else {
        timer = setTimeout(typeIdea, 400);
      }
    }
    function startIdeas() {
      clearTimeout(timer);
      refreshPlaceholders();
      if (!motion.matches && (activeTab === "all" || activeTab === "homes")) {
        timer = setTimeout(typeIdea, 1600);
      }
    }
    motion.addEventListener("change", startIdeas);
    startIdeas();
  }

  if (userMenuBtn && userDropdown) {
    userMenuBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      setUserMenu(userDropdown.classList.contains("d-none"));
    });
  }

  // Close all popovers/dropdowns on outside click
  document.addEventListener("click", (e) => {
    if (userDropdown && !userDropdown.contains(e.target)) {
      setUserMenu(false);
    }
    if (dateSeg && !dateSeg.contains(e.target)) {
      datePopover?.classList.add("d-none");
    }
    if (guestSeg && !guestSeg.contains(e.target)) {
      guestPopover?.classList.add("d-none");
    }
  });

  // "Log in or sign up" Modal
  const pageTitle = document.title;
  function closeAuthModal() {
    if (!authModal || authModal.classList.contains("d-none")) return;
    authModal.classList.add("d-none");
    document.title = pageTitle;
  }

  openAuthModalBtn?.addEventListener("click", () => {
    setUserMenu(false);
    authModal?.classList.remove("d-none");
    document.title = document.getElementById("wlAuthModalTitle")?.textContent.trim() || pageTitle;
  });

  closeAuthModalBtn?.addEventListener("click", closeAuthModal);

  authModal?.addEventListener("click", (e) => {
    if (e.target === authModal) closeAuthModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeAuthModal();
      if (userDropdown?.contains(document.activeElement)) userMenuBtn.focus();
      setUserMenu(false);
      datePopover?.classList.add("d-none");
      guestPopover?.classList.add("d-none");
    }
  });
})();
