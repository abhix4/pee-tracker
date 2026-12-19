import { drizzle } from "drizzle-orm/d1";
import { and, eq, gte, lt, desc } from "drizzle-orm";
import { users, urinationLogs, waterLogs, trackingSessions } from "../schema";
export const database = (db: D1Database) => drizzle(db);
export async function user(db: D1Database) {
  return database(db).select().from(users).get();
}
export async function active(db: D1Database, id: number) {
  return database(db)
    .select()
    .from(trackingSessions)
    .where(
      and(
        eq(trackingSessions.userId, id),
        eq(trackingSessions.status, "active"),
      ),
    )
    .get();
}
export async function logs(
  db: D1Database,
  id: number,
  start: number,
  end: number,
) {
  const d = database(db);
  const [pee, water] = await Promise.all([
    d
      .select()
      .from(urinationLogs)
      .where(
        and(
          eq(urinationLogs.userId, id),
          gte(urinationLogs.createdAt, start),
          lt(urinationLogs.createdAt, end),
        ),
      )
      .orderBy(urinationLogs.createdAt, urinationLogs.id),
    d
      .select()
      .from(waterLogs)
      .where(
        and(
          eq(waterLogs.userId, id),
          gte(waterLogs.createdAt, start),
          lt(waterLogs.createdAt, end),
        ),
      )
      .orderBy(waterLogs.createdAt, waterLogs.id),
  ]);
  return { pee, water };
}
export async function sessions(db: D1Database, id: number) {
  return database(db)
    .select()
    .from(trackingSessions)
    .where(eq(trackingSessions.userId, id))
    .orderBy(desc(trackingSessions.startedAt))
    .limit(30);
}
export interface Mutation {
  sql: string;
  args?: unknown[];
}
// D1 batches are atomic and serialized. Every write checks the receipt in the SAME batch.
export async function commit(
  db: D1Database,
  update: number,
  now: number,
  mutations: Mutation[],
) {
  if (!Number.isSafeInteger(update)) throw new Error("Invalid update ID");
  const guard = `NOT EXISTS (SELECT 1 FROM processed_updates WHERE update_id = ${update})`;
  const statements = mutations.map((m) =>
    db.prepare(m.sql.replaceAll("$fresh", guard)).bind(...(m.args ?? [])),
  );
  statements.push(
    db
      .prepare(
        "INSERT OR IGNORE INTO processed_updates(update_id,processed_at) VALUES (?,?) RETURNING update_id",
      )
      .bind(update, now),
  );
  const results = await db.batch(statements);
  return results.at(-1)!.results.length > 0;
}
