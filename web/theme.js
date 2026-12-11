// Light or dark. "Auto" follows the system; a choice made with the header button is remembered.
// Loaded in <head> so the page never flashes the wrong colours.
(() => {
  try {
    const t = localStorage.getItem("theme");
    if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
  } catch {}
})();
