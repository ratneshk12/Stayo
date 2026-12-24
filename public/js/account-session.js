// Keep the default icon visible if a remote picture is unavailable.
document.querySelectorAll(".wl-avatar img").forEach(image => {
  const show = () => {
    if (image.naturalWidth) {
      image.hidden = false;
      image.previousElementSibling.hidden = true;
    }
  };
  image.addEventListener("load", show, { once: true });
  if (image.complete) show();
});

// Don't leave a previous account's inbox or edit controls open in another tab.
(() => {
  const key = "stayo.sessionChanged";
  function refresh() {
    if (location.pathname === "/messages") location.replace("/messages");
    else location.reload();
  }

  try {
    // Share only the time of the change. Credentials stay out of local storage.
    if (document.currentScript.hasAttribute("data-changed")) {
      localStorage.setItem(key, String(Date.now()));
    }
    const openedAt = localStorage.getItem(key);
    window.addEventListener("storage", event => {
      if (event.key === key && event.newValue !== openedAt) refresh();
    });
    window.addEventListener("pageshow", event => {
      if (event.persisted && localStorage.getItem(key) !== openedAt) refresh();
    });
  } catch {
    // Storage can be disabled. Every protected request still checks the session.
  }
})();
