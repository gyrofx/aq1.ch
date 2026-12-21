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
    const asBob = await (await req("GET", "/api/meals", BOB)).json();
    expect(asBob.entries).toHaveLength(1);
    expect(asBob.entries[0].mine).toBe(false);
    expect(asBob.entries[0].owner_hash).toBeUndefined();
    expect(JSON.stringify(asBob)).not.toContain(ALICE);

    const asAlice = await (await req("GET", "/api/meals", ALICE)).json();
    expect(asAlice.entries[0].mine).toBe(true);
    expect(asAlice.slots).toHaveLength(4);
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

describe("pages", () => {
  test("info page and planner are served", async () => {
    const info = await fetch(`${base}/neujahr-uf-em-stoos/`);
    expect(info.status).toBe(200);
    expect(await info.text()).toContain("Flamberghuis");

    const planner = await fetch(`${base}/neujahr-uf-em-stoos/${SECRET}`);
    expect(planner.status).toBe(200);
    expect(planner.headers.get("X-Robots-Tag")).toContain("noindex");
  });

  test("directory without slash redirects", async () => {
    const res = await fetch(`${base}/neujahr-uf-em-stoos`, { redirect: "manual" });
    expect(res.status).toBe(301);
  });

  test("planner source is not reachable without the secret, unknown paths 404", async () => {
    expect((await fetch(`${base}/neujahr-uf-em-stoos/wrong`)).status).toBe(404);
    expect((await fetch(`${base}/planen.html`)).status).toBe(404);
    expect((await fetch(`${base}/..%2fsrc%2fplanen.html`)).status).toBe(404);
    expect((await fetch(`${base}/..%2f..%2fserver.ts`)).status).toBe(404);
  });
});
