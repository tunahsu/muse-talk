import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** One conversation thread. Each session keeps its own turns and its own
 * rolling summary of the older turns (summary covers turns up to
 * summaryUpToTurnId); memories are shared across every session. */
export const sessions = sqliteTable("sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  // Compacted summary of this session's older turns, written by the agent
  // (saveSummary) once the uncompacted tail grows past the threshold.
  summary: text("summary"),
  summaryUpToTurnId: integer("summary_up_to_turn_id").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

/** One exchange: what the user said, and the character's reply when it comes. */
export const turns = sqliteTable("turns", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // The session this exchange belongs to; older turns sit in session 1.
  sessionId: integer("session_id").notNull().default(1),
  userText: text("user_text").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  // 1 once spawnTask accepted the task.
  dispatched: integer("dispatched").notNull().default(0),
  // JSON of [{ emotion, text, spoken }], one element per sentence, from saveReply:
  // text is the Traditional Chinese subtitle, spoken the Japanese read aloud.
  segments: text("segments"),
  repliedAt: integer("replied_at", { mode: "timestamp_ms" }),
  error: text("error"),
});

/** What the character keeps about the user, written by the agent (remember). */
export const memories = sqliteTable("memories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  text: text("text").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

/** Per-space settings, such as whether the voice is on. */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
