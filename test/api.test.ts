import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "../server";
import { loadConfig } from "../src/config";

const SECRET = "test-secret";
const ALICE = "alice-token-0000000000";
const BOB = "bob-token-00000000000000";
const ADMIN = "admin-token-000000000000";

const dataDir = mkdtempSync(join(tmpdir(), "aq1-test-"));
const config = loadConfig({ PLAN_SECRET: SECRET, ADMIN_TOKEN: ADMIN, DATA_DIR: dataDir, PORT: "0" });
let server: ReturnType<typeof createServer>;
let base: string;

beforeAll(() => {
  server = createServer(config);
  base = server.url.origin;
});
afterAll(() => {
  server.stop(true);
  rmSync(dataDir, { recursive: true, force: true });
});

function req(method: string, path: string, token?: string, body?: unknown) {
  return fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { "X-Owner-Token": token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const api = `/api/${SECRET}/meals`;
const extrasApi = `/api/${SECRET}/extras`;
const planApi = `/api/${SECRET}/plan`;
const dinner = { day: "2026-12-31", meal: "znacht", who: "Familie Winter", menu: "Raclette", note: "" };

describe("meal API", () => {
  let id: number;

  test("create returns 201 and the entry", async () => {
    const res = await req("POST", api, ALICE, dinner);
    expect(res.status).toBe(201);
    const entry = await res.json();
    expect(entry).toMatchObject({ who: "Familie Winter", menu: "Raclette", mine: true });
    id = entry.id;
  });

  test("same cell again is 409", async () => {
    const res = await req("POST", api, BOB, { ...dinner, who: "Bob" });
    expect(res.status).toBe(409);
  });

  test("invalid slots are rejected", async () => {
    for (const slot of [
      { day: "2026-12-30", meal: "zmorge" },
      { day: "2026-12-31", meal: "zmorge" },
      { day: "2027-01-02", meal: "znacht" },
      { day: "2026-12-31", meal: "zmittag" },
      { day: "2027-03-01", meal: "znacht" },
    ]) {
      const res = await req("POST", api, ALICE, { ...dinner, ...slot });
      expect(res.status).toBe(400);
    }
  });

  test("missing name, too long fields and missing token are rejected", async () => {
    const slot = { day: "2027-01-01", meal: "znacht" };
    expect((await req("POST", api, ALICE, { ...slot, who: "  " })).status).toBe(400);
    expect((await req("POST", api, ALICE, { ...slot, who: "x", menu: "y".repeat(501) })).status).toBe(400);
    expect((await req("POST", api, undefined, { ...slot, who: "x" })).status).toBe(401);
  });

  test("writes without the secret are 404", async () => {
    expect((await req("POST", "/api/wrong/meals", ALICE, dinner)).status).toBe(404);
    expect((await req("DELETE", `/api/wrong/meals/${id}`, ALICE)).status).toBe(404);
  });

  test("others cannot update or delete", async () => {
    expect((await req("PUT", `${api}/${id}`, BOB, { who: "Bob" })).status).toBe(403);
    expect((await req("DELETE", `${api}/${id}`, BOB)).status).toBe(403);
  });

  test("GET marks own entries and never leaks owner_hash", async () => {
    const asBob = await (await req("GET", planApi, BOB)).json();
    expect(asBob.meals).toHaveLength(1);
    expect(asBob.meals[0].mine).toBe(false);
    expect(asBob.meals[0].owner_hash).toBeUndefined();
    expect(JSON.stringify(asBob)).not.toContain(ALICE);

    const asAlice = await (await req("GET", planApi, ALICE)).json();
    expect(asAlice.meals[0].mine).toBe(true);
    expect(asAlice.slots).toHaveLength(4);
  });

  test("reading needs the secret", async () => {
    expect((await req("GET", "/api/meals")).status).toBe(404);
    expect((await req("GET", "/api/wrong/plan")).status).toBe(404);
  });

  test("owner can update", async () => {
    const res = await req("PUT", `${api}/${id}`, ALICE, { who: "Winters", menu: "Fondue", note: "mit Brot" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ who: "Winters", menu: "Fondue", note: "mit Brot" });
  });

  test("admin can update and delete any entry", async () => {
    expect((await req("PUT", `${api}/${id}`, ADMIN, { who: "Admin fix" })).status).toBe(200);
    expect((await req("DELETE", `${api}/${id}`, ADMIN)).status).toBe(200);
    expect((await req("DELETE", `${api}/${id}`, ALICE)).status).toBe(404);
  });

  test("released cell can be taken by someone else", async () => {
    expect((await req("POST", api, BOB, dinner)).status).toBe(201);
  });
});

describe("extras API", () => {
  let id: number;

  test("create, list and validate", async () => {
    const res = await req("POST", extrasApi, ALICE, { who: "Rabea + Martin", text: "Martin isst vegetarisch" });
    expect(res.status).toBe(201);
    id = (await res.json()).id;
    expect((await req("POST", extrasApi, ALICE, { who: "Rabea + Martin", text: "Raclette-Öfeli" })).status).toBe(201);
    expect((await req("POST", extrasApi, ALICE, { who: "x", text: "  " })).status).toBe(400);
    expect((await req("POST", extrasApi, ALICE, { who: "", text: "x" })).status).toBe(400);
    expect((await req("POST", extrasApi, ALICE, { who: "x", text: "y".repeat(501) })).status).toBe(400);
    expect((await req("POST", extrasApi, undefined, { who: "x", text: "y" })).status).toBe(401);

    const plan = await (await req("GET", planApi, BOB)).json();
    expect(plan.extras.map((e: { text: string }) => e.text)).toEqual(["Martin isst vegetarisch", "Raclette-Öfeli"]);
    expect(plan.extras[0].mine).toBe(false);
    expect(plan.extras[0].owner_hash).toBeUndefined();
  });

  test("only the owner or admin can change", async () => {
    expect((await req("PUT", `${extrasApi}/${id}`, BOB, { who: "Bob", text: "hack" })).status).toBe(403);
    expect((await req("DELETE", `${extrasApi}/${id}`, BOB)).status).toBe(403);
    const res = await req("PUT", `${extrasApi}/${id}`, ALICE, { who: "Rabea + Martin", text: "Rabea isst vegetarisch" });
    expect(res.status).toBe(200);
    expect((await res.json()).text).toBe("Rabea isst vegetarisch");
    expect((await req("DELETE", `${extrasApi}/${id}`, ADMIN)).status).toBe(200);
    expect((await req("DELETE", `${extrasApi}/${id}`, ALICE)).status).toBe(404);
  });

  test("writes without the secret are 404", async () => {
    expect((await req("POST", "/api/wrong/extras", ALICE, { who: "x", text: "y" })).status).toBe(404);
  });
});

describe("pages", () => {
  test("home is public, the Stoos page only behind the secret", async () => {
    expect((await fetch(`${base}/`)).status).toBe(200);
    expect((await fetch(`${base}/neujahr-uf-em-stoos/`)).status).toBe(404);
    expect((await fetch(`${base}/neujahr-uf-em-stoos`)).status).toBe(404);
    expect((await fetch(`${base}/neujahr-uf-em-stoos/wrong`)).status).toBe(404);

    const page = await fetch(`${base}/neujahr-uf-em-stoos/${SECRET}`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Flamberghuis");
    expect(page.headers.get("X-Robots-Tag")).toContain("noindex");
    expect(page.headers.get("Referrer-Policy")).toBe("no-referrer");
  });

  test("page source and server files are not reachable", async () => {
    for (const path of ["/stoos.html", "/..%2fsrc%2fstoos.html", "/..%2f..%2fserver.ts", "/..%2fdata%2fstoos.sqlite"]) {
      expect((await fetch(base + path)).status).toBe(404);
    }
  });
});
