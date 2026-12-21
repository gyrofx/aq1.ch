import type { BunRequest } from "bun";
import { join, resolve, sep } from "node:path";
import { stat } from "node:fs/promises";
import { LIMITS, MEAL_LABELS, SLOTS, isValidSlot, loadConfig, type Config } from "./src/config";
import { hashToken, openDb, type Db, type ExtraRow, type MealRow } from "./src/db";

const PUBLIC_DIR = resolve(import.meta.dir, "public");
const STOOS_HTML = join(import.meta.dir, "src", "stoos.html");

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const error = (status: number, message: string) => json({ error: message }, status);

function ownerToken(req: Request): string | null {
  const token = req.headers.get("X-Owner-Token")?.trim();
  return token && token.length >= 16 && token.length <= 200 ? token : null;
}

/** Reads trimmed string fields from a JSON body; `who` is always required. */
function parseInput<K extends keyof typeof LIMITS>(
  body: unknown,
  keys: readonly K[],
  required: Partial<Record<K, string>>,
): Record<K, string> | string {
  if (!body || typeof body !== "object") return "Ungültige Anfrage";
  const b = body as Record<string, unknown>;
  const input = {} as Record<K, string>;
  for (const key of keys) {
    const value = b[key] ?? "";
    if (typeof value !== "string") return `Feld ${key} ist ungültig`;
    input[key] = value.trim();
    if (input[key].length > LIMITS[key]) return `Feld ${key} ist zu lang (max. ${LIMITS[key]})`;
    if (!input[key] && required[key]) return required[key]!;
  }
  return input;
}

const parseMeal = (body: unknown) =>
  parseInput(body, ["who", "menu", "note"] as const, { who: "Bitte gib an, wer verantwortlich ist" });
const parseExtra = (body: unknown) =>
  parseInput(body, ["who", "text"] as const, { who: "Bitte gib an, wer du bist", text: "Bitte schreib etwas" });

async function readBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

async function serveStatic(pathname: string): Promise<Response | null> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const target = resolve(PUBLIC_DIR, "." + decoded);
  if (target !== PUBLIC_DIR && !target.startsWith(PUBLIC_DIR + sep)) return null;

  const info = await stat(target).catch(() => null);
  if (!info) return null;
  if (info.isDirectory()) {
    if (!pathname.endsWith("/")) return Response.redirect(pathname + "/", 301);
    const index = Bun.file(join(target, "index.html"));
    return (await index.exists()) ? new Response(index) : null;
  }
  const headers: Record<string, string> = {};
  if (decoded.startsWith("/images/")) headers["Cache-Control"] = "public, max-age=86400";
  return new Response(Bun.file(target), { headers });
}

export function createServer(config: Config, db: Db = openDb(config.dataDir)) {
  const adminHash = config.adminToken ? hashToken(config.adminToken) : null;
  const api = `/api/${config.planSecret}`;

  const canEdit = (row: { owner_hash: string }, tokenHash: string | null) =>
    tokenHash !== null && (tokenHash === row.owner_hash || tokenHash === adminHash);

  const publicMeal = (row: MealRow, tokenHash: string | null) => ({
    id: row.id,
    day: row.day,
    meal: row.meal,
    who: row.who,
    menu: row.menu,
    note: row.note,
    updated_at: row.updated_at,
    mine: canEdit(row, tokenHash),
  });

  const publicExtra = (row: ExtraRow, tokenHash: string | null) => ({
    id: row.id,
    who: row.who,
    text: row.text,
    updated_at: row.updated_at,
    mine: canEdit(row, tokenHash),
  });

  const tokenHashOf = (req: Request) => {
    const token = ownerToken(req);
    return token ? hashToken(token) : null;
  };

  /** PUT and DELETE handlers for one table, with the owner check. */
  function editable<Row extends { owner_hash: string }, Input>(table: {
    get: (id: number) => Row | null;
    update: (id: number, input: Input) => Row | null;
    remove: (id: number) => unknown;
    parse: (body: unknown) => Input | string;
    toPublic: (row: Row, tokenHash: string | null) => unknown;
  }) {
    async function handle(req: BunRequest, action: "update" | "delete") {
      const tokenHash = tokenHashOf(req);
      if (!tokenHash) return error(401, "Fehlendes Token");
      const id = Number(req.params.id);
      const row = Number.isInteger(id) ? table.get(id) : null;
      if (!row) return error(404, "Eintrag nicht gefunden");
      if (!canEdit(row, tokenHash)) return error(403, "Das ist nicht dein Eintrag");
      if (action === "delete") {
        table.remove(id);
        return json({ ok: true });
      }
      const input = table.parse(await readBody(req));
      if (typeof input === "string") return error(400, input);
      return json(table.toPublic(table.update(id, input)!, tokenHash));
    }
    return {
      PUT: (req: BunRequest) => handle(req, "update"),
      DELETE: (req: BunRequest) => handle(req, "delete"),
    };
  }

  return Bun.serve({
    port: config.port,
    routes: {
      [`/neujahr-uf-em-stoos/${config.planSecret}`]: () =>
        new Response(Bun.file(STOOS_HTML), {
          headers: {
            "X-Robots-Tag": "noindex, nofollow",
            "Cache-Control": "no-store",
            // Links to other sites must not leak the secret URL.
            "Referrer-Policy": "no-referrer",
          },
        }),

      [`${api}/plan`]: {
        GET: (req: BunRequest) => {
          const tokenHash = tokenHashOf(req);
          return json({
            slots: SLOTS,
            mealLabels: MEAL_LABELS,
            meals: db.list().map((row) => publicMeal(row, tokenHash)),
            extras: db.extras.list().map((row) => publicExtra(row, tokenHash)),
          });
        },
      },

      [`${api}/meals`]: {
        POST: async (req: BunRequest) => {
          const tokenHash = tokenHashOf(req);
          if (!tokenHash) return error(401, "Fehlendes Token");
          const body = (await readBody(req)) as Record<string, unknown> | null;
          if (!body || !isValidSlot(body.day, body.meal)) return error(400, "Ungültiger Tag oder Mahlzeit");
          const input = parseMeal(body);
          if (typeof input === "string") return error(400, input);
          const row = db.insert(body.day as string, body.meal as string, input, tokenHash);
          if (!row) return error(409, "Diese Mahlzeit hat schon jemand übernommen");
          return json(publicMeal(row, tokenHash), 201);
        },
      },

      [`${api}/meals/:id`]: editable({
        get: db.get,
        update: db.update,
        remove: db.remove,
        parse: parseMeal,
        toPublic: publicMeal,
      }),

      [`${api}/extras`]: {
        POST: async (req: BunRequest) => {
          const tokenHash = tokenHashOf(req);
          if (!tokenHash) return error(401, "Fehlendes Token");
          const input = parseExtra(await readBody(req));
          if (typeof input === "string") return error(400, input);
          return json(publicExtra(db.extras.insert(input, tokenHash), tokenHash), 201);
        },
      },

      [`${api}/extras/:id`]: editable({
        get: db.extras.get,
        update: db.extras.update,
        remove: db.extras.remove,
        parse: parseExtra,
        toPublic: publicExtra,
      }),
    },

    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname.startsWith("/api/")) return error(404, "Nicht gefunden");
      if (req.method === "GET" || req.method === "HEAD") {
        const res = await serveStatic(url.pathname);
        if (res) return res;
      }
      return new Response(Bun.file(join(PUBLIC_DIR, "404.html")), { status: 404 });
    },
  });
}

if (import.meta.main) {
  const config = loadConfig();
  const server = createServer(config);
  console.log(`Listening on ${server.url}`);
  if (process.env.NODE_ENV !== "production") {
    console.log(`Stoos: ${server.url}neujahr-uf-em-stoos/${config.planSecret}`);
  }
}
