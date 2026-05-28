(function () {
  const ENHANCED = "data-search-enhanced";

  document.addEventListener("DOMContentLoaded", () => {
    enhanceSelects(document);
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === 1) enhanceSelects(node);
        });
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });

  function enhanceSelects(scope) {
    const selects = [];
    if (scope.matches?.("select")) selects.push(scope);
    selects.push(...Array.from(scope.querySelectorAll?.("select") || []));
    selects
      .filter((select) => !select.multiple && !select.closest(".searchable-native") && !select.hasAttribute(ENHANCED))
      .forEach(enhanceSelect);
  }

  function enhanceSelect(select) {
    select.setAttribute(ENHANCED, "true");
    const wrap = document.createElement("div");
    wrap.className = "searchable-native";
    const input = document.createElement("input");
    input.className = "searchable-native-input";
    input.type = "text";
    input.autocomplete = "off";
    input.placeholder = select.options[0]?.textContent || "Search";
    const menu = document.createElement("div");
    menu.className = "searchable-native-menu";

    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    wrap.appendChild(input);
    wrap.appendChild(menu);

    let activeIndex = 0;
    const sync = () => {
      const selected = select.options[select.selectedIndex];
      input.value = selected && selected.value ? selected.textContent : "";
      input.placeholder = select.options[0]?.textContent || "Search";
    };
    const render = (query = "", open = false) => {
      const options = Array.from(select.options);
      const q = query.toLowerCase();
      const scored = options
        .map((option, index) => ({ option, index, score: score(option.textContent, q) }))
        .filter((item) => !q || item.score >= 0)
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .slice(0, 40);
      menu.innerHTML = scored.map((item, index) => `
        <button type="button" class="${item.option.selected || index === activeIndex ? "active" : ""}" data-index="${item.index}">
          ${escapeHtml(item.option.textContent)}
        </button>
      `).join("");
      menu.classList.toggle("open", open);
    };
    const choose = (index) => {
      select.selectedIndex = Number(index);
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
      sync();
      menu.classList.remove("open");
    };

    input.addEventListener("focus", () => {
      activeIndex = 0;
      render(input.value, true);
    });
    input.addEventListener("input", () => {
      activeIndex = 0;
      render(input.value, true);
    });
    input.addEventListener("keydown", (event) => {
      const buttons = menu.querySelectorAll("button");
      if (event.key === "ArrowDown") {
        event.preventDefault();
        activeIndex = Math.min(buttons.length - 1, activeIndex + 1);
        render(input.value, true);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        activeIndex = Math.max(0, activeIndex - 1);
        render(input.value, true);
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (buttons[activeIndex]) choose(buttons[activeIndex].dataset.index);
      } else if (event.key === "Escape") {
        menu.classList.remove("open");
        sync();
      }
    });
    menu.addEventListener("mousedown", (event) => {
      const button = event.target.closest("button");
      if (button) choose(button.dataset.index);
    });
    select.addEventListener("change", sync);
    new MutationObserver(() => {
      sync();
      render(input.value, false);
    }).observe(select, { childList: true, subtree: true, attributes: true });
    document.addEventListener("click", (event) => {
      if (!wrap.contains(event.target)) {
        menu.classList.remove("open");
        sync();
      }
    });
    sync();
  }

  function score(value, query) {
    const text = String(value || "").toLowerCase();
    if (!query) return 0;
    if (text.includes(query)) return 100 - text.indexOf(query);
    let cursor = 0;
    let total = 0;
    for (const char of query) {
      const found = text.indexOf(char, cursor);
      if (found < 0) return -1;
      total += Math.max(1, 12 - (found - cursor));
      cursor = found + 1;
    }
    return total;
  }

  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  }
})();
