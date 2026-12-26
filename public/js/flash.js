// Errors stay visible until dismissed. Only transient confirmations time out.
document.querySelectorAll(".stayo-flashes .alert-success").forEach(notice => {
  setTimeout(() => notice.remove(), 4000);
});
