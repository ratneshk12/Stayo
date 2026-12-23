(() => {
  const root = document.getElementById("messages");
  if (!root) return;
  const $ = selector => root.querySelector(selector);
  const inbox = $("#threadList");
  const panel = $("#activeChat");
  const historyView = $(".chat-history");
  const log = $("#messageLog");
  const older = $("#olderMessages");
  const notice = $(".chat-notice");
  const form = $("#chatForm");
  const text = $("#messageText");
  const name = $("#messageName");
  const send = $("#sendMessage");
  const params = new URLSearchParams(location.search);
  const listingId = params.get("listing");
  let threadId = params.get("thread");
  let current, lastInbox, lastRead, sending, refreshing, refreshAgain;

  async function request(path, data) {
    const response = await fetch("/messages/" + path, data && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body) throw new Error(body?.error || "Couldn’t load messages.");
    return body;
  }

  function report(error, retry) {
    notice.hidden = false;
    notice.querySelector("span").textContent = error.message;
    notice.querySelector("button").onclick = () => {
      notice.hidden = true;
      retry();
    };
  }

  function setThread(id) {
    threadId = id;
    history.replaceState(null, "", "/messages?thread=" + encodeURIComponent(id));
    name.hidden = $("#startChat").hidden = true;
    $("#startChat").hidden = true;
  }

  function setIdentity(node, thread) {
    const label = thread.otherName || "Host";
    node.querySelector(".chat-avatar").textContent = label.trim().split(/\s+/).slice(0, 2)
      .map(word => Array.from(word)[0]).join("").toUpperCase();
    node.querySelector("strong, h2").textContent = label;
    node.querySelector(".thread-title, #chatListing").textContent = thread.title;
  }

  function timestamp(node, value, short = false) {
    const date = new Date(value);
    const today = date.toDateString() === new Date().toDateString();
    const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const day = date.toLocaleDateString([], { month: "short", day: "numeric" });
    node.dateTime = value;
    node.title = date.toLocaleString();
    node.textContent = today ? time : short ? day : day + " · " + time;
  }

  function renderInbox(threads) {
    const snapshot = JSON.stringify([threads, threadId]);
    if (snapshot === lastInbox) return;
    lastInbox = snapshot;
    const focused = inbox.contains(document.activeElement) && document.activeElement.href;
    const rows = threads.map(thread => {
      const row = document.getElementById("threadTemplate").content.firstElementChild.cloneNode(true);
      row.href = "/messages?thread=" + encodeURIComponent(thread.id);
      if (thread.id === threadId) row.setAttribute("aria-current", "page");
      setIdentity(row, thread);
      row.querySelector(".thread-preview").textContent = thread.preview;
      timestamp(row.querySelector("time"), thread.updatedAt, true);
      const badge = row.querySelector(".thread-unread");
      badge.hidden = !thread.unread;
      badge.textContent = thread.unread;
      badge.setAttribute("aria-label", thread.unread + " unread");
      return row;
    });
    inbox.replaceChildren(...rows);
    if (focused) rows.find(row => row.href === focused)?.focus({ preventScroll: true });
    $("#emptyInbox").hidden = Boolean(rows.length);
    root.classList.toggle("is-empty", !rows.length && !current);
    $("#chooseThread").hidden = Boolean(current) || !rows.length;
  }

  const nearBottom = () => historyView.scrollHeight - historyView.scrollTop - historyView.clientHeight < 48;
  const displayed = new Set();
  function addMessages(messages, prepend = false, forceScroll = false) {
    const follow = forceScroll || nearBottom() || !log.childElementCount;
    const fragment = document.createDocumentFragment();
    for (const message of messages) {
      if (displayed.has(message.id)) continue;
      displayed.add(message.id);
      const bubble = document.createElement("div");
      bubble.className = message.mine ? "chat-message mine" : "chat-message";
      bubble.dataset.id = message.id;
      const content = document.createElement("p");
      content.textContent = message.text;
      content.dir = "auto";
      const time = document.createElement("time");
      timestamp(time, message.createdAt);
      bubble.append(content, time);
      fragment.append(bubble);
    }
    if (prepend) log.prepend(fragment);
    else log.append(fragment);
    if (follow && !prepend) historyView.scrollTop = historyView.scrollHeight;
  }

  const threadPath = () => "threads/" + encodeURIComponent(threadId);
  async function loadOlder() {
    older.disabled = true;
    try {
      const page = await request(threadPath() + "?before=" + encodeURIComponent(log.firstElementChild.dataset.id));
      const fromBottom = historyView.scrollHeight - historyView.scrollTop;
      older.hidden = !page.hasMore;
      addMessages(page.messages, true);
      historyView.scrollTop = historyView.scrollHeight - fromBottom;
    } catch (error) {
      report(error, loadOlder);
    } finally {
      older.disabled = false;
    }
  }

  async function markRead() {
    const through = log.lastElementChild?.dataset.id;
    if (!current?.unread || !through || lastRead === through || document.hidden || !nearBottom()) return;
    lastRead = through;
    try {
      await request(threadPath() + "/read", { through });
      refresh();
    } catch (error) {
      lastRead = null;
      report(error, markRead);
    }
  }

  // Coalesce notifications that arrive during an inbox or history request.
  async function refresh() {
    if (refreshing) {
      refreshAgain = true;
      return;
    }
    refreshing = true;
    try {
      const query = listingId && !threadId ? "?listing=" + encodeURIComponent(listingId) : "";
      const data = await request("inbox" + query);
      if (data.selectedId && !threadId) setThread(data.selectedId);
      current = threadId ? data.threads.find(item => item.id === threadId) : data.draft;
      renderInbox(data.threads);
      if (threadId && !current) throw new Error("Conversation unavailable.");
      if (!current) return;
      setIdentity(panel, current);
      $("#chatListing").href = "/listings/" + encodeURIComponent(current.listingId);
      panel.hidden = false;
      root.classList.add("is-open");
      name.hidden = $("#startChat").hidden = Boolean(threadId);
      if (threadId) {
        const page = await request(threadPath());
        if (!log.childElementCount) older.hidden = !page.hasMore;
        addMessages(page.messages);
        markRead();
      }
    } catch (error) {
      if (!lastInbox) inbox.replaceChildren();
      report(error, refresh);
    } finally {
      refreshing = false;
      if (refreshAgain) {
        refreshAgain = false;
        refresh();
      }
    }
  }

  function resizeComposer() {
    text.style.height = "auto";
    text.style.height = text.scrollHeight + "px";
    send.disabled = sending || !text.value.trim();
  }
  text.addEventListener("input", resizeComposer);
  text.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!send.disabled) form.requestSubmit();
    }
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const message = text.value.trim();
    if (sending || !message || !current) return;
    sending = send.disabled = true;
    notice.hidden = true;
    try {
      const target = threadId ? { threadId } : { listingId, name: name.value.trim() || "Guest" };
      const result = await request("send", { ...target, text: message });
      if (!threadId) setThread(result.threadId);
      if (text.value.trim() === message) text.value = "";
      addMessages([result.message], false, true);
      refresh();
    } catch (error) {
      report(error, () => form.requestSubmit());
    } finally {
      sending = false;
      resizeComposer();
      text.focus({ preventScroll: true });
    }
  });
  older.addEventListener("click", loadOlder);
  historyView.addEventListener("scroll", markRead, { passive: true });
  window.addEventListener("messages:change", refresh);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  refresh();
})();
