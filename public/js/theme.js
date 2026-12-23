(() => {
  const root = document.documentElement;
  const storageKey = "stayo.theme";
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
  let choice = "system";

  function applyTheme(value) {
    choice = value === "light" || value === "dark" ? value : "system";
    const systemTheme = systemDark.matches ? "dark" : "light";
    root.dataset.bsTheme = choice === "system" ? systemTheme : choice;
    for (const button of document.querySelectorAll("[data-theme-choice]")) {
      button.setAttribute("aria-pressed", String(button.dataset.themeChoice === choice));
    }
  }

  // Set Bootstrap's color mode before the first paint, even on a direct page visit.
  try { choice = localStorage.getItem(storageKey); } catch { /* Storage may be disabled. */ }
  applyTheme(choice);
  systemDark.addEventListener("change", () => {
    if (choice === "system") applyTheme(choice);
  });
  window.addEventListener("storage", event => {
    if (event.key === storageKey || event.key === null) applyTheme(event.newValue);
  });

  document.addEventListener("DOMContentLoaded", () => {
    const picker = document.getElementById("wlTheme");
    if (!picker) return;
    const trigger = picker.querySelector("summary");
    applyTheme(choice);

    function closePicker() {
      picker.open = false;
      trigger.focus({ preventScroll: true });
    }

    function selectTheme(value) {
      applyTheme(value);
      try { localStorage.setItem(storageKey, choice); } catch { /* Keep this page usable. */ }
      if (picker.open) closePicker();
    }

    picker.addEventListener("click", event => {
      const button = event.target.closest("[data-theme-choice]");
      if (button) selectTheme(button.dataset.themeChoice);
    });
    function dismissOutside(event) {
      if (picker.open && !picker.contains(event.target)) picker.open = false;
    }
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && picker.open) closePicker();
      if (!event.shiftKey || event.key.toLowerCase() !== "d" || event.repeat ||
          event.ctrlKey || event.metaKey || event.altKey || event.isComposing ||
          event.target.isContentEditable || event.target.closest("input, textarea, select")) return;
      event.preventDefault();
      selectTheme(root.dataset.bsTheme === "dark" ? "light" : "dark");
    });
  });
})();
