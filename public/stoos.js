import { el, entryContent, renderMatrix } from "./matrix.js";

const TOKEN_KEY = "stoos-owner";
const NAME_KEY = "stoos-name";

const secret = location.pathname.replace(/\/+$/, "").split("/").pop();
const api = `/api/${secret}`;

function ownerToken() {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get("owner");
  if (fromHash) {
    localStorage.setItem(TOKEN_KEY, fromHash);
    history.replaceState(null, "", location.pathname);
  }
  let token = localStorage.getItem(TOKEN_KEY);
  if (!token) {
    token = crypto.randomUUID();
    localStorage.setItem(TOKEN_KEY, token);
  }
  return token;
}

const token = ownerToken();
const plannerRoot = document.getElementById("planner");
const extrasRoot = document.getElementById("extras");
const status = document.getElementById("status");

let data = null;
let editing = null; // "meal:<day>|<meal>" or "extra:<id>" of the open form
let busy = false;
let statusTimer;
let extraDraft = ""; // text of the "new extra" form, kept across re-renders

function setStatus(message) {
  clearTimeout(statusTimer);
  status.textContent = message || "";
  status.hidden = !message;
  if (message) statusTimer = setTimeout(() => setStatus(""), 6000);
}

async function call(method, path, body) {
  const res = await fetch(api + path, {
    method,
    headers: { "Content-Type": "application/json", "X-Owner-Token": token },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.error || `Fehler ${res.status}`);
  return payload;
}

async function load() {
  try {
    data = await call("GET", "/plan");
  } catch {
    setStatus("Konnte die Einträge nicht laden. Bitte Seite neu laden.");
  }
  render();
}

// Runs a write. On success everything is reloaded; on error the open form is
// left as it is (so nothing typed gets lost) and the message is shown.
async function run(action, button) {
  if (busy) return;
  busy = true;
  setStatus("");
  if (button) button.disabled = true;
  try {
    await action();
    editing = null;
    await load();
  } catch (err) {
    setStatus(err.message);
  } finally {
    busy = false;
    if (button) button.disabled = false;
  }
}

function startEditing(key) {
  editing = key;
  render();
  document.querySelector(`[data-key="${CSS.escape(key)}"] input`)?.focus();
}

function cancel() {
  editing = null;
  setStatus("");
  load();
}

function whoInput(value) {
  const input = el("input", { name: "who", required: true, maxlength: 60, autocomplete: "off", placeholder: "z.B. Rabea + Martin" });
  input.value = value ?? localStorage.getItem(NAME_KEY) ?? "";
  return input;
}

function textarea(name, value, placeholder, required = false) {
  const area = el("textarea", { name, maxlength: 500, placeholder, required });
  area.value = value ?? "";
  return area;
}

function formButtons(submitLabel, withCancel) {
  return el(
    "div",
    { class: "cell-actions" },
    el("button", { type: "submit", class: "primary" }, submitLabel),
    withCancel && el("button", { type: "button", onclick: cancel }, "Abbrechen"),
  );
}

/* ---------- Meal plan ---------- */

function mealForm(slot, meal, entry, key) {
  const who = whoInput(entry?.who);
  const menu = textarea("menu", entry?.menu, "z.B. Raclette");
  const note = textarea("note", entry?.note, "Optional");

  const onsubmit = (event) => {
    event.preventDefault();
    const body = { who: who.value, menu: menu.value, note: note.value };
    localStorage.setItem(NAME_KEY, body.who.trim());
    run(
      () => (entry ? call("PUT", `/meals/${entry.id}`, body) : call("POST", "/meals", { day: slot.day, meal, ...body })),
      event.submitter,
    );
  };

  return el(
    "form",
    { class: "cell-form", onsubmit, "data-key": key },
    el("label", {}, "Wer", who),
    el("label", {}, "Menü", menu),
    el("label", {}, "Notiz", note),
    formButtons("Speichern", true),
  );
}

function renderCell(slot, meal, entry) {
  const key = `meal:${slot.day}|${meal}`;
  if (editing === key && (!entry || entry.mine)) {
    return { className: entry ? "mine" : "open", children: [mealForm(slot, meal, entry, key)] };
  }
  if (!entry) {
    return {
      className: "open",
      children: [
        el("div", {}, "noch offen"),
        el("div", { class: "cell-actions" }, el("button", { class: "primary", onclick: () => startEditing(key) }, "Übernehmen")),
      ],
    };
  }
  if (!entry.mine) return { className: "taken", children: entryContent(entry) };

  const release = (event) => {
    if (confirm(`${entry.who}: diesen Znacht wirklich wieder freigeben?`)) {
      run(() => call("DELETE", `/meals/${entry.id}`), event.currentTarget);
    }
  };
  return {
    className: "mine",
    children: [
      ...entryContent(entry),
      el(
        "div",
        { class: "cell-actions" },
        el("button", { onclick: () => startEditing(key) }, "Bearbeiten"),
        el("button", { onclick: release }, "Freigeben"),
      ),
    ],
  };
}

/* ---------- Extras ---------- */

function extraForm(entry, key) {
  const who = whoInput(entry?.who);
  const text = textarea("text", entry ? entry.text : extraDraft, "z.B. Wir essen vegetarisch und bringen Spiele mit", true);
  if (!entry) text.addEventListener("input", () => (extraDraft = text.value));

  const onsubmit = (event) => {
    event.preventDefault();
    const body = { who: who.value, text: text.value };
    localStorage.setItem(NAME_KEY, body.who.trim());
    run(async () => {
      if (entry) return call("PUT", `/extras/${entry.id}`, body);
      await call("POST", "/extras", body);
      extraDraft = "";
    }, event.submitter);
  };

  return el(
    "form",
    { class: "cell-form", onsubmit, "data-key": key },
    el("label", {}, "Wer", who),
    el("label", {}, "Was", text),
    formButtons(entry ? "Speichern" : "Hinzufügen", Boolean(entry)),
  );
}

function renderExtra(entry) {
  const key = `extra:${entry.id}`;
  if (editing === key && entry.mine) {
    return el("li", { class: "extra mine" }, extraForm(entry, key));
  }
  const remove = (event) => {
    if (confirm("Diesen Eintrag wirklich löschen?")) {
      run(() => call("DELETE", `/extras/${entry.id}`), event.currentTarget);
    }
  };
  return el(
    "li",
    { class: entry.mine ? "extra mine" : "extra" },
    el("div", { class: "cell-who" }, entry.who),
    el("div", { class: "cell-menu" }, entry.text),
    entry.mine &&
      el(
        "div",
        { class: "cell-actions" },
        el("button", { onclick: () => startEditing(key) }, "Bearbeiten"),
        el("button", { onclick: remove }, "Löschen"),
      ),
  );
}

function renderExtras() {
  const list = data.extras.length
    ? el("ul", { class: "extras" }, data.extras.map(renderExtra))
    : el("p", { class: "hint" }, "Noch keine Einträge.");
  const add = el("div", { class: "extra extra-new" }, el("div", { class: "cell-who" }, "Neuer Eintrag"), extraForm(null, "extra:new"));
  return [list, add];
}

/* ---------- Render ---------- */

function render() {
  if (!data) return;
  plannerRoot.replaceChildren(renderMatrix({ slots: data.slots, mealLabels: data.mealLabels, entries: data.meals }, renderCell));
  extrasRoot.replaceChildren(...renderExtras());
}

// "Use on another device" link
const deviceLink = `${location.origin}${location.pathname}#owner=${encodeURIComponent(token)}`;
const linkInput = document.getElementById("device-link");
linkInput.value = deviceLink;
document.getElementById("copy-link").addEventListener("click", async (event) => {
  try {
    await navigator.clipboard.writeText(deviceLink);
    event.target.textContent = "Kopiert ✓";
  } catch {
    linkInput.select();
  }
});

load();

// Opening the personal link in a tab that already shows the page only changes the hash.
window.addEventListener("hashchange", () => location.reload());
