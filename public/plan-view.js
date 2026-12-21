import { entryContent, fetchMeals, renderMatrix } from "./matrix.js";

const target = document.getElementById("meal-plan");

try {
  const data = await fetchMeals();
  target.replaceChildren(
    renderMatrix(data, (slot, meal, entry) =>
      entry
        ? { className: "taken", children: entryContent(entry) }
        : { className: "open", children: ["noch offen"] },
    ),
  );
} catch {
  // Keep the static fallback text.
}
