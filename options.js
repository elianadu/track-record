(() => {
  const container = document.getElementById("axes");
  const resetBtn = document.getElementById("reset");
  const saved = document.getElementById("saved");
  let saveTimer = null;

  function render(weights) {
    container.replaceChildren();
    for (const axis of RT_AXES) {
      const div = document.createElement("div");
      div.className = "axis";
      div.innerHTML = `
        <div class="axis-head">
          <label for="w-${axis.id}">${axis.label}</label>
          <span class="pct" id="pct-${axis.id}"></span>
        </div>
        <p>${axis.description}</p>
        <input type="range" id="w-${axis.id}" min="0" max="100" step="1" value="${weights[axis.id] ?? 20}">
      `;
      container.append(div);
    }
    updatePercents(weights);
    for (const axis of RT_AXES) {
      document.getElementById(`w-${axis.id}`).addEventListener("input", onChange);
    }
  }

  function currentWeights() {
    const w = {};
    for (const axis of RT_AXES) w[axis.id] = Number(document.getElementById(`w-${axis.id}`).value);
    return w;
  }

  function updatePercents(weights) {
    const total = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
    for (const axis of RT_AXES) {
      document.getElementById(`pct-${axis.id}`).textContent = `${Math.round((weights[axis.id] / total) * 100)}%`;
    }
  }

  function onChange() {
    const weights = currentWeights();
    updatePercents(weights);
    chrome.storage.local.set({ rtWeights: weights }, () => {
      saved.classList.add("show");
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => saved.classList.remove("show"), 1000);
    });
  }

  resetBtn.addEventListener("click", () => {
    chrome.storage.local.set({ rtWeights: RT_DEFAULT_WEIGHTS }, () => render(RT_DEFAULT_WEIGHTS));
  });

  chrome.storage.local.get({ rtWeights: RT_DEFAULT_WEIGHTS }, ({ rtWeights }) => render(rtWeights));
})();
