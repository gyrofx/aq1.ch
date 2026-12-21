import { el, entryContent, fetchMeals, renderMatrix } from "./matrix.js";

const TOKEN_KEY = "stoos-owner";
const NAME_KEY = "stoos-name";

const secret = location.pathname.replace(/\/+$/, "").split("/").pop();
const api = `/api/${secret}/meals`;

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
const root = document.getElementById("planner");
const status = document.getElementById("status");

let data = null;
let editing = null; // "day|meal" of the cell whose form is open
let busy = false;

function setStatus(message) {
  status.textContent = message || "";
}

async function call(method, url, body) {
  const res = await fetch(url, {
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
    data = await fetchMeals(token);
    setStatus("");
  } catch {
    setStatus("Konnte den Plan nicht laden. Bitte Seite neu laden.");
  }
  render();
}

// Runs a write. On success the plan is reloaded; on error the open form is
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

function form(slot, meal, entry) {
  const who = el("input", {
    name: "who",
    required: true,
    maxlength: 60,
    autocomplete: "off",
    placeholder: "z.B. Rabea + Martin",
  });
  who.value = entry?.who ?? localStorage.getItem(NAME_KEY) ?? "";
  const menu = el("textarea", { name: "menu", maxlength: 500, placeholder: "z.B. Raclette" });
  menu.value = entry?.menu ?? "";
  const note = el("textarea", { name: "note", maxlength: 500, placeholder: "Optional, z.B. bringt eigenes Raclette-Öfeli" });
  note.value = entry?.note ?? "";

  const onsubmit = (event) => {
    event.preventDefault();
    const body = { who: who.value, menu: menu.value, note: note.value };
    localStorage.setItem(NAME_KEY, body.who.trim());
    run(
      () =>
        entry
          ? call("PUT", `${api}/${entry.id}`, body)
          : call("POST", api, { day: slot.day, meal, ...body }),
      event.submitter,
    );
  };

  return el(
    "form",
    { class: "cell-form", onsubmit },
    el("label", {}, "Wer", who),
    el("label", {}, "Menü", menu),
    el("label", {}, "Notiz", note),
    el(
      "div",
      { class: "cell-actions" },
      el("button", { type: "submit", class: "primary" }, "Speichern"),
      el("button", { type: "button", onclick: () => { editing = null; setStatus(""); load(); } }, "Abbrechen"),
    ),
  );
}

function renderCell(slot, meal, entry) {
  const key = `${slot.day}|${meal}`;
  if (editing === key && (!entry || entry.mine)) {
    return { className: entry ? "mine" : "open", children: [form(slot, meal, entry)] };
  }
  const open = () => {
    editing = key;
    render();
    document.querySelector(".cell-form input")?.focus();
  };
  if (!entry) {
    return {
      className: "open",
      children: [
        el("div", {}, "noch offen"),
        el("div", { class: "cell-actions" }, el("button", { class: "primary", onclick: open }, "Übernehmen")),
      ],
    };
  }
  if (!entry.mine) return { className: "taken", children: entryContent(entry) };

  const release = (event) => {
    if (confirm(`${entry.who}: diese Mahlzeit wirklich wieder freigeben?`)) {
      run(() => call("DELETE", `${api}/${entry.id}`), event.currentTarget);
    }
  };
  return {
    className: "mine",
    children: [
      ...entryContent(entry),
      el(
        "div",
        { class: "cell-actions" },
        el("button", { onclick: open }, "Bearbeiten"),
        el("button", { onclick: release }, "Freigeben"),
      ),
    ],
  };
}

function render() {
  if (!data) return;
  root.replaceChildren(renderMatrix(data, renderCell));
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

// Opening the personal link in a tab that already shows the planner only changes the hash.
window.addEventListener("hashchange", () => location.reload());
