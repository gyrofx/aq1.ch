import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

export interface MealRow {
  id: number;
  day: string;
  meal: string;
  who: string;
  menu: string;
  note: string;
  owner_hash: string;
  updated_at: string;
}

export interface ExtraRow {
  id: number;
  who: string;
  text: string;
  owner_hash: string;
  created_at: string;
  updated_at: string;
}

export interface ExtraInput {
  who: string;
  text: string;
}

export interface MealInput {
  who: string;
  menu: string;
  note: string;
}

export function hashToken(token: string): string {
  return new Bun.CryptoHasher("sha256").update(token).digest("hex");
}

export function openDb(dataDir: string) {
  mkdirSync(dataDir, { recursive: true });
  const db = new Database(join(dataDir, "stoos.sqlite"), { create: true, strict: true });
  db.run("PRAGMA journal_mode = WAL");
  db.run(`CREATE TABLE IF NOT EXISTS meals (
    id INTEGER PRIMARY KEY,
    day TEXT NOT NULL,
    meal TEXT NOT NULL,
    who TEXT NOT NULL,
    menu TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    owner_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(day, meal)
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS extras (
    id INTEGER PRIMARY KEY,
    who TEXT NOT NULL,
    text TEXT NOT NULL,
    owner_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);

  const listStmt = db.query<MealRow, []>("SELECT * FROM meals ORDER BY day, meal");
  const getStmt = db.query<MealRow, { id: number }>("SELECT * FROM meals WHERE id = $id");
  const insertStmt = db.query<MealRow, Record<string, string>>(
    `INSERT INTO meals (day, meal, who, menu, note, owner_hash, updated_at)
     VALUES ($day, $meal, $who, $menu, $note, $owner_hash, $updated_at)
     ON CONFLICT(day, meal) DO NOTHING
     RETURNING *`,
  );
  const updateStmt = db.query<MealRow, Record<string, string | number>>(
    `UPDATE meals SET who = $who, menu = $menu, note = $note, updated_at = $updated_at
     WHERE id = $id RETURNING *`,
  );
  const deleteStmt = db.query<null, { id: number }>("DELETE FROM meals WHERE id = $id");

  const extraListStmt = db.query<ExtraRow, []>("SELECT * FROM extras ORDER BY created_at, id");
  const extraGetStmt = db.query<ExtraRow, { id: number }>("SELECT * FROM extras WHERE id = $id");
  const extraInsertStmt = db.query<ExtraRow, Record<string, string>>(
    `INSERT INTO extras (who, text, owner_hash, created_at, updated_at)
     VALUES ($who, $text, $owner_hash, $now, $now) RETURNING *`,
  );
  const extraUpdateStmt = db.query<ExtraRow, Record<string, string | number>>(
    "UPDATE extras SET who = $who, text = $text, updated_at = $now WHERE id = $id RETURNING *",
  );
  const extraDeleteStmt = db.query<null, { id: number }>("DELETE FROM extras WHERE id = $id");

  return {
    list: () => listStmt.all(),
    get: (id: number) => getStmt.get({ id }),
    /** Returns null when the cell is already taken. */
    insert: (day: string, meal: string, input: MealInput, ownerHash: string) =>
      insertStmt.get({ day, meal, ...input, owner_hash: ownerHash, updated_at: new Date().toISOString() }),
    update: (id: number, input: MealInput) =>
      updateStmt.get({ id, ...input, updated_at: new Date().toISOString() }),
    remove: (id: number) => deleteStmt.run({ id }),
    extras: {
      list: () => extraListStmt.all(),
      get: (id: number) => extraGetStmt.get({ id }),
      insert: (input: ExtraInput, ownerHash: string) =>
        extraInsertStmt.get({ ...input, owner_hash: ownerHash, now: new Date().toISOString() })!,
      update: (id: number, input: ExtraInput) =>
        extraUpdateStmt.get({ id, ...input, now: new Date().toISOString() }),
      remove: (id: number) => extraDeleteStmt.run({ id }),
    },
    close: () => db.close(),
  };
}

export type Db = ReturnType<typeof openDb>;
