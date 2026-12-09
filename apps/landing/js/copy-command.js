(function () {
  "use strict";
  // Every command block (.cmd) has its own copy button; the "$ " prompt is not copied.
  document.querySelectorAll(".cmd").forEach((block) => {
    const btn = block.querySelector(".copy");
    const code = block.querySelector("code");
    if (!btn || !code) return;
    btn.addEventListener("click", () => {
      const text = code.textContent.replace(/^\s*\$\s*/, "");
      const done = () => { btn.textContent = "copiado"; setTimeout(() => { btn.textContent = "copiar"; }, 1600); };
      const fallback = () => { const r = document.createRange(); r.selectNodeContents(code); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); };
      try { navigator.clipboard.writeText(text).then(done, fallback); } catch (e) { fallback(); }
    });
  });
})();
