// Shared rendering of the meal matrix (info page + planner).

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "class") node.className = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export async function fetchMeals(ownerToken) {
  const res = await fetch("/api/meals", {
    headers: ownerToken ? { "X-Owner-Token": ownerToken } : {},
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export function entryContent(entry) {
  return [
    el("div", { class: "cell-who" }, entry.who),
    entry.menu && el("div", { class: "cell-menu" }, entry.menu),
    entry.note && el("div", { class: "cell-note" }, entry.note),
  ];
}

/**
 * Builds the matrix table. `renderCell(slot, meal, entry)` returns the cell's
 * children and class; entry is undefined for an open cell.
 */
export function renderMatrix({ slots, mealLabels, entries }, renderCell) {
  const meals = Object.keys(mealLabels);
  const byKey = new Map(entries.map((e) => [`${e.day}|${e.meal}`, e]));

  return el(
    "table",
    { class: "matrix" },
    el("thead", {}, el("tr", {}, el("td", { class: "corner", "aria-hidden": "true" }), meals.map((m) => el("th", { scope: "col" }, mealLabels[m])))),
    el(
      "tbody",
      {},
      slots.map((slot) =>
        el(
          "tr",
          {},
          el("th", { scope: "row" }, slot.label),
          meals.map((meal) => {
            const fixed = slot.fixed?.[meal];
            if (fixed) {
              return el("td", { class: "fixed" }, el("div", { class: "cell-meal" }, mealLabels[meal]), el("div", { class: "cell-who" }, fixed));
            }
            if (!slot.meals.includes(meal)) return el("td", { class: "none" }, "–");
            const { className, children } = renderCell(slot, meal, byKey.get(`${slot.day}|${meal}`));
            return el("td", { class: className }, el("div", { class: "cell-meal" }, mealLabels[meal]), children);
          }),
        ),
      ),
    ),
  );
}
