(() => {
  // Keep the password field and its feedback together for Bootstrap validation.
  document.querySelectorAll('[data-auth-form] input[type="password"]').forEach(input => {
    const control = document.createElement("div");
    control.className = "password-control";
    const feedback = document.getElementById(input.id + "Error");
    input.before(control);
    control.append(input);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "password-visibility";
    button.setAttribute("aria-controls", input.id);
    const icon = document.createElement("i");
    icon.setAttribute("aria-hidden", "true");
    button.append(icon);
    control.append(button);
    if (feedback) control.append(feedback);

    const label = input.labels[0].textContent.trim().toLowerCase();
    function update() {
      const hidden = input.type === "password";
      button.setAttribute("aria-label", (hidden ? "Show " : "Hide ") + label);
      icon.className = hidden ? "fa-regular fa-eye-slash" : "fa-regular fa-eye";
    }
    button.addEventListener("click", () => {
      input.type = input.type === "password" ? "text" : "password";
      update();
    });
    update();
  });

  const alert = document.querySelector(".auth-notices [role=alert]");
  if (alert) alert.focus();

  const form = document.querySelector('#wlAuthModal form[action="/login"]');
  if (!form) return;
  const error = document.getElementById("modalLoginError");
  const submit = form.querySelector('button[type="submit"]');
  const password = form.elements.password;
  form.addEventListener("input", () => { error.hidden = true; });
  form.addEventListener("submit", async event => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (submit.disabled) return;
    error.hidden = true;
    submit.disabled = true;
    try {
      const response = await fetch(form.action, {
        method: "POST",
        headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
        body: new URLSearchParams(new FormData(form)),
      });
      const result = await response.json().catch(() => null);
      if (response.ok && result?.redirectTo) {
        location.assign(result.redirectTo);
        return;
      }
      error.textContent = result?.error || "We couldn’t log you in. Please try again.";
    } catch {
      error.textContent = "Couldn’t reach Stayo. Check your connection and try again.";
    } finally {
      submit.disabled = false;
    }
    password.value = "";
    error.hidden = false;
    error.focus();
  });
})();
