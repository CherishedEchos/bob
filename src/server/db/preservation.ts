/**
 * Release safety: proves, record by record, that a start-up which changes the
 * database's structure keeps every existing record exactly as it was.
 *
 * Before the schema is upgraded, every row of every table is fingerprinted
 * (a SHA-256 of all its values, uploaded file bytes included, since those live
 * in file_blobs). After the upgrade the same rows are fingerprinted again,
 * using only the columns that existed before. The result — per table: records
 * before/after, missing, changed and added — is saved in release_checks and
 * written to the server log, so nobody needs a server shell to verify a deploy.
 * Only counts, table names, record ids and column names are stored: never values.
 *
 * Nothing here changes business data. If the check itself fails, start-up
 * carries on (and the failure is recorded) rather than taking the service down.
 */
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

type TableSnap = { columns: string[]; rows: Map<string, string> };
export type Snapshot = Map<string, TableSnap>;

export interface TableResult {
  table: string;
  before: number;
  after: number;
  missing: number;
  changed: number;
  added: number;
  newColumns: string[];
  /** Up to 20 ids of missing or changed records, for investigation (ids only). */
  examples: { id: string; problem: "missing" | "changed"; columns?: string[] }[];
}

export interface PreservationReport {
  id: string;
  ranAt: string;
  /** Commit being started, when the host provides it (Render: RENDER_GIT_COMMIT). */
  commit: string | null;
  schemaChanged: boolean;
  tables: TableResult[];
  totals: { tables: number; before: number; after: number; missing: number; changed: number; added: number };
  /** "preserved": nothing missing or changed. "review": something needs a human look. */
  verdict: "preserved" | "review";
  error?: string;
}

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

function tables(db: DatabaseSync): string[] {
  return (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'release_checks' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
}

function columns(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${quote(table)})`).all() as { name: string }[]).map((c) => c.name);
}

function valueKey(v: unknown): string {
  if (v === null || v === undefined) return "∅";
  if (v instanceof Uint8Array) return `b:${createHash("sha256").update(v).digest("hex")}`;
  return `${typeof v}:${String(v)}`;
}

function rowHash(row: Record<string, unknown>, cols: string[]): string {
  const h = createHash("sha256");
  for (const c of cols) h.update(`${c}=${valueKey(row[c])}\u0000`);
  return h.digest("hex");
}

function* rowsOf(db: DatabaseSync, table: string, cols: string[]): Generator<Record<string, unknown>> {
  const stmt = db.prepare(`SELECT rowid AS __rowid, ${cols.map(quote).join(", ")} FROM ${quote(table)}`);
  const it = (stmt as unknown as { iterate?: () => Iterable<Record<string, unknown>> }).iterate;
  if (typeof it === "function") yield* it.call(stmt);
  else yield* stmt.all() as Record<string, unknown>[];
}

/** A record's identity: its id column where it has one, otherwise SQLite's rowid. */
const identity = (row: Record<string, unknown>, cols: string[]) => (cols.includes("id") && row.id != null ? `id:${row.id}` : `rowid:${row.__rowid}`);

/** Fingerprint every row of every table. */
export function snapshot(db: DatabaseSync): Snapshot {
  const out: Snapshot = new Map();
  for (const t of tables(db)) {
    const cols = columns(db, t);
    const rows = new Map<string, string>();
    for (const row of rowsOf(db, t, cols)) rows.set(identity(row, cols), rowHash(row, cols));
    out.set(t, { columns: cols, rows });
  }
  return out;
}

/** Compare the database now with a snapshot taken before, on the columns that existed then. */
export function compare(db: DatabaseSync, before: Snapshot, schemaChanged: boolean): PreservationReport {
  const results: TableResult[] = [];
  const nowTables = new Set(tables(db));
  for (const [t, snap] of before) {
    const r: TableResult = { table: t, before: snap.rows.size, after: 0, missing: 0, changed: 0, added: 0, newColumns: [], examples: [] };
    if (!nowTables.has(t)) {
      r.missing = snap.rows.size;
      r.examples.push({ id: "(whole table)", problem: "missing" });
      results.push(r);
      continue;
    }
    const nowCols = columns(db, t);
    r.newColumns = nowCols.filter((c) => !snap.columns.includes(c));
    const lostCols = snap.columns.filter((c) => !nowCols.includes(c));
    const seen = new Set<string>();
    // Columns that disappeared count as a change to every row that had them.
    const cols = snap.columns.filter((c) => nowCols.includes(c));
    for (const row of rowsOf(db, t, nowCols)) {
      r.after++;
      const key = identity(row, nowCols);
      const was = snap.rows.get(key);
      if (was === undefined) {
        r.added++;
        continue;
      }
      seen.add(key);
      const same = lostCols.length === 0 && rowHash(row, cols) === was;
      if (!same) {
        r.changed++;
        if (r.examples.length < 20) r.examples.push({ id: key, problem: "changed", columns: lostCols.length ? lostCols : undefined });
      }
    }
    for (const key of snap.rows.keys()) {
      if (seen.has(key)) continue;
      r.missing++;
      if (r.examples.length < 20) r.examples.push({ id: key, problem: "missing" });
    }
    results.push(r);
  }
  for (const t of nowTables) {
    if (before.has(t)) continue;
    const n = (db.prepare(`SELECT COUNT(*) AS n FROM ${quote(t)}`).get() as { n: number }).n;
    results.push({ table: t, before: 0, after: n, missing: 0, changed: 0, added: n, newColumns: columns(db, t), examples: [] });
  }
  const sum = (k: "before" | "after" | "missing" | "changed" | "added") => results.reduce((a, r) => a + r[k], 0);
  const totals = { tables: results.length, before: sum("before"), after: sum("after"), missing: sum("missing"), changed: sum("changed"), added: sum("added") };
  return {
    id: `rc_${Date.now().toString(36)}`,
    ranAt: new Date().toISOString(),
    commit: process.env.RENDER_GIT_COMMIT ?? null,
    schemaChanged,
    tables: results,
    totals,
    // A schema upgrade must never add a workspace or a login (e.g. fictional demo data).
    verdict: totals.missing === 0 && totals.changed === 0 && !results.some((r) => (r.table === "orgs" || r.table === "users") && r.added > 0) ? "preserved" : "review",
  };
}

const DDL = "CREATE TABLE IF NOT EXISTS release_checks (id TEXT PRIMARY KEY, ran_at TEXT NOT NULL, commit_sha TEXT, verdict TEXT NOT NULL, report TEXT NOT NULL)";

export function saveReport(db: DatabaseSync, report: PreservationReport) {
  db.exec(DDL);
  db.prepare("INSERT INTO release_checks (id, ran_at, commit_sha, verdict, report) VALUES (?, ?, ?, ?, ?)").run(report.id, report.ranAt, report.commit, report.verdict, JSON.stringify(report));
  const t = report.totals;
  const line = `[bob] Release check: ${report.verdict === "preserved" ? "all existing records preserved" : "NEEDS REVIEW"} — ${t.before} records before, ${t.after} after, ${t.missing} missing, ${t.changed} changed, ${t.added} added across ${t.tables} tables${report.commit ? ` (commit ${report.commit.slice(0, 7)})` : ""}.`;
  if (report.verdict === "preserved") console.log(line);
  else console.error(line, JSON.stringify(report.tables.filter((r) => r.missing || r.changed)));
}

export function latestReports(db: DatabaseSync, limit = 5): PreservationReport[] {
  db.exec(DDL);
  return (db.prepare("SELECT report FROM release_checks ORDER BY ran_at DESC LIMIT ?").all(limit) as { report: string }[]).map((r) => JSON.parse(r.report) as PreservationReport);
}

/** Whether this start-up will change the structure of an existing database. */
export function schemaWillChange(db: DatabaseSync, expected: Record<string, string[]>, schemaVersion: number): boolean {
  const existing = new Set(tables(db));
  if (existing.size === 0 || !existing.has("orgs")) return false; // a brand-new database: nothing to preserve
  const version = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
  if (version < schemaVersion) return true;
  for (const [t, cols] of Object.entries(expected)) {
    if (!existing.has(t)) return true;
    const have = new Set(columns(db, t));
    if (cols.some((c) => !have.has(c))) return true;
  }
  return false;
}

/**
 * Run `upgrade` (the normal start-up), checking record preservation around it
 * when it will change an existing database's structure (or always, with
 * BOB_RELEASE_CHECK=always). Never blocks start-up.
 */
export function withPreservationCheck(db: DatabaseSync, expected: Record<string, string[]>, schemaVersion: number, upgrade: () => void) {
  let before: Snapshot | undefined;
  let changing = false;
  try {
    changing = schemaWillChange(db, expected, schemaVersion);
    const always = (process.env.BOB_RELEASE_CHECK ?? "").toLowerCase() === "always" && tables(db).includes("orgs");
    if (changing || always) before = snapshot(db);
  } catch (e) {
    console.error("[bob] Release check: couldn't fingerprint records before start-up:", e);
  }
  upgrade();
  if (!before) return;
  try {
    saveReport(db, compare(db, before, changing));
  } catch (e) {
    console.error("[bob] Release check: couldn't compare records after start-up:", e);
  }
}
