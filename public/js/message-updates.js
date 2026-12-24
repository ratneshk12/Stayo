(() => {
  const badge = document.getElementById("messageUnread");
  if (!badge) return;
  let stream, timer, pending, repeat;

  function stop() {
    clearTimeout(timer);
    stream?.close();
    stream = null;
    pending?.abort();
  }

  function changed() {
    if (document.hidden) return;
    window.dispatchEvent(new Event("messages:change"));
    updateCount();
  }

  function connect() {
    if (stream || !window.EventSource) return;
    stream = new EventSource("/messages/stream");
    // Catch changes between the initial fetch and opening or reconnecting.
    stream.onopen = stream.onmessage = changed;
    stream.onerror = () => {
      clearTimeout(timer);
      timer = setTimeout(changed, 5000);
    };
  }

  async function updateCount() {
    if (pending) {
      repeat = true;
      return;
    }
    clearTimeout(timer);
    pending = new AbortController();
    let active = true;
    try {
      const response = await fetch("/messages/unread", { signal: pending.signal });
      if (!response.ok) return;
      const data = await response.json();
      active = data.active;
      badge.hidden = !data.unread;
      badge.textContent = data.unread > 99 ? "99+" : String(data.unread);
      badge.closest("a").setAttribute("aria-label", data.unread ? "Messages, " + data.unread + " unread" : "Messages");
      if (active && !document.hidden) connect();
      else stop();
    } catch {
      // Keep the last count until the connection returns.
    } finally {
      const aborted = pending.signal.aborted;
      pending = null;
      if (repeat) {
        repeat = false;
        if (!document.hidden) updateCount();
      } else if (!aborted && active && !document.hidden) {
        // Poll when streaming isn't supported, and reconcile across server instances.
        timer = setTimeout(changed, stream?.readyState === 1 ? 60000 : 5000);
      }
    }
  }

  window.addEventListener("pagehide", stop);
  window.addEventListener("pageshow", event => { if (event.persisted) changed(); });
  document.addEventListener("visibilitychange", () => document.hidden ? stop() : changed());
  if (!document.hidden) updateCount();
})();
