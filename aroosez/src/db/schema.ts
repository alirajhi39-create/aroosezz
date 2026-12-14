import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import type { SiteAssets, SiteSecrets } from "@/lib/shared";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

/** One row per school / kindergarten that launched the initiative. */
export const initiatives = pgTable("initiatives", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  ownerName: text("owner_name").notNull(),
  ownerRole: text("owner_role").notNull(),
  schoolName: text("school_name").notNull(),
  schoolKind: text("school_kind").notNull().default("school"),
  city: text("city").notNull().default(""),
  passHash: text("pass_hash").notNull(),
  requireApproval: boolean("require_approval").notNull().default(false),
  prayers: integer("prayers").notNull().default(0),
  entryCounter: integer("entry_counter").notNull().default(0),
  isDemo: boolean("is_demo").notNull().default(false),
  /** Uploaded sounds and backgrounds (media ids) plus the background volume. */
  assets: jsonb("assets").$type<SiteAssets>().notNull().default({}),
  /** Server-only values (connected Google account). Never sent to browsers. */
  secrets: jsonb("secrets").$type<SiteSecrets>().notNull().default({}),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Binary uploads (drawings as PNG, short videos). */
export const media = pgTable("media", {
  id: uuid("id").primaryKey().defaultRandom(),
  initiativeId: uuid("initiative_id")
    .notNull()
    .references(() => initiatives.id, { onDelete: "cascade" }),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const entries = pgTable(
  "entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    seq: serial("seq").notNull(),
    number: integer("number").notNull().default(0),
    initiativeId: uuid("initiative_id")
      .notNull()
      .references(() => initiatives.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    role: text("role").notNull().default(""),
    type: text("type").notNull(),
    text: text("text").notNull().default(""),
    cardStyle: text("card_style").notNull().default(""),
    grade: text("grade").notNull().default(""),
    mediaId: uuid("media_id").references(() => media.id, { onDelete: "set null" }),
    /** Public URL of a file kept in object storage. Preferred over mediaId (database fallback). */
    mediaUrl: text("media_url"),
    mediaType: text("media_type").notNull().default(""),
    hidden: boolean("hidden").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("entries_initiative_seq_idx").on(t.initiativeId, t.seq)],
);

export const adminSessions = pgTable("admin_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  initiativeId: uuid("initiative_id")
    .notNull()
    .references(() => initiatives.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
