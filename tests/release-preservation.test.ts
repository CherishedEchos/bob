/**
 * The release check that runs when a start-up upgrades an existing database:
 * every existing record is fingerprinted before and compared after. It must
 * report 0 missing / 0 changed for a real upgrade, and must catch a missing
 * record, a changed value, a changed file and a new workspace.
 */
import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { compare, latestReports, saveReport, schemaWillChange, snapshot, withPreservationCheck } from "@/server/db/preservation";

function oldDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE orgs (id TEXT PRIMARY KEY, name TEXT, config TEXT);
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT);
    CREATE TABLE jobs (id TEXT PRIMARY KEY, org_id TEXT, title TEXT, quoted_value REAL);
    CREATE TABLE file_blobs (file_id TEXT, org_id TEXT, kind TEXT, data BLOB);
    INSERT INTO orgs VALUES ('org_a', 'Imaginary Builders', '{}');
    INSERT INTO users VALUES ('u1', 'someone@example.test');
    INSERT INTO jobs VALUES ('j1', 'org_a', 'Kitchen', 12000), ('j2', 'org_a', 'Loft', NULL);
    INSERT INTO file_blobs VALUES ('f1', 'org_a', 'original', x'00010203');`);
  db.exec("PRAGMA user_version = 5");
  return db;
}
const expected = { jobs: ["id", "org_id", "title", "quoted_value", "weekend_work"] };

describe("Release check — record preservation", () => {
  it("an additive upgrade preserves every record (new empty columns don't count as changes)", () => {
    const db = oldDb();
    expect(schemaWillChange(db, expected, 5)).toBe(true);
    withPreservationCheck(db, expected, 5, () => db.exec("ALTER TABLE jobs ADD COLUMN weekend_work INTEGER"));
    const [r] = latestReports(db);
    expect(r.verdict).toBe("preserved");
    expect(r.totals).toMatchObject({ before: 5, after: 5, missing: 0, changed: 0, added: 0 });
    expect(r.tables.find((t) => t.table === "jobs")!.newColumns).toEqual(["weekend_work"]);
    // The next restart has nothing to upgrade, so no further report.
    expect(schemaWillChange(db, expected, 5)).toBe(false);
    withPreservationCheck(db, expected, 5, () => undefined);
    expect(latestReports(db)).toHaveLength(1);
  });

  it("catches a deleted record, a changed value (including a missing value turned into 0) and a changed file", () => {
    const db = oldDb();
    const before = snapshot(db);
    db.exec("DELETE FROM jobs WHERE id = 'j1'");
    db.exec("UPDATE jobs SET quoted_value = 0 WHERE id = 'j2'");
    db.exec("UPDATE file_blobs SET data = x'09' WHERE file_id = 'f1'");
    const r = compare(db, before, true);
    expect(r.verdict).toBe("review");
    const jobs = r.tables.find((t) => t.table === "jobs")!;
    expect(jobs).toMatchObject({ missing: 1, changed: 1 });
    expect(jobs.examples.map((e) => e.id).sort()).toEqual(["id:j1", "id:j2"]);
    expect(r.tables.find((t) => t.table === "file_blobs")!.changed).toBe(1);
  });

  it("flags any workspace or login added by an upgrade (e.g. fictional demo data)", () => {
    const db = oldDb();
    const before = snapshot(db);
    db.exec("INSERT INTO orgs VALUES ('org_oakline', 'Oakline Flooring', '{}')");
    const r = compare(db, before, true);
    expect(r.verdict).toBe("review");
    expect(r.tables.find((t) => t.table === "orgs")!.added).toBe(1);
  });

  it("stores counts, ids and column names only — never record contents", () => {
    const db = oldDb();
    const before = snapshot(db);
    db.exec("UPDATE jobs SET title = 'Secret customer detail' WHERE id = 'j1'");
    saveReport(db, compare(db, before, true));
    const raw = (db.prepare("SELECT report FROM release_checks").get() as { report: string }).report;
    expect(raw).not.toMatch(/Secret|Kitchen|someone@|12000/);
  });

  it("a brand-new database has nothing to check", () => {
    expect(schemaWillChange(new DatabaseSync(":memory:"), expected, 5)).toBe(false);
  });
});
