import { join } from "node:path";

export type Meal = "zmorge" | "znacht";

/** `meals` can be claimed in the planner; `fixed` cells are shown read-only. */
export const SLOTS: { day: string; label: string; meals: Meal[]; fixed?: Partial<Record<Meal, string>> }[] = [
  { day: "2026-12-30", label: "Mi 30.12.", meals: ["znacht"] },
  { day: "2026-12-31", label: "Do 31.12.", meals: ["znacht"], fixed: { zmorge: "Iris, Felix + Steffi" } },
  { day: "2027-01-01", label: "Fr 1.1.", meals: ["znacht"], fixed: { zmorge: "Iris, Felix + Steffi" } },
  { day: "2027-01-02", label: "Sa 2.1.", meals: [], fixed: { zmorge: "Iris, Felix + Steffi" } },
];

export const MEAL_LABELS: Record<Meal, string> = {
  zmorge: "Zmorge",
  znacht: "Znacht",
};

export const LIMITS = { who: 60, menu: 500, note: 500, text: 500 };

export function isValidSlot(day: unknown, meal: unknown): boolean {
  return SLOTS.some((s) => s.day === day && (s.meals as string[]).includes(meal as string));
}

export interface Config {
  port: number;
  dataDir: string;
  planSecret: string;
  adminToken: string | null;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const production = env.NODE_ENV === "production";
  const planSecret = env.PLAN_SECRET || (production ? "" : "dev");
  if (!planSecret) throw new Error("PLAN_SECRET must be set in production");
  if (!/^[A-Za-z0-9_-]+$/.test(planSecret)) throw new Error("PLAN_SECRET may only contain A-Z a-z 0-9 _ -");
  return {
    port: env.PORT ? Number(env.PORT) : 3000,
    dataDir: env.DATA_DIR || join(import.meta.dir, "..", "data"),
    planSecret,
    adminToken: env.ADMIN_TOKEN || null,
  };
}
