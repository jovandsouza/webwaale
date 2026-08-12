import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { translatePgSql } from '../src/db.js';

/**
 * The production database path translates portable SQL into PostgreSQL before
 * execution. These tests lock down that translation so services keep writing
 * one portable dialect that works on both SQLite (dev/tests) and PostgreSQL.
 */
describe('PostgreSQL SQL translation (translatePgSql)', () => {
  it('converts ? placeholders to $1..$n in order', () => {
    const sql = 'SELECT * FROM enquiries WHERE status = ? AND package = ? ORDER BY id DESC LIMIT ? OFFSET ?';
    assert.equal(
      translatePgSql(sql),
      'SELECT * FROM enquiries WHERE status = $1 AND package = $2 ORDER BY id DESC LIMIT $3 OFFSET $4',
    );
  });

  it('does not rewrite ? inside string literals', () => {
    assert.equal(
      translatePgSql("SELECT * FROM t WHERE name = 'what?' AND status = ?"),
      "SELECT * FROM t WHERE name = 'what?' AND status = $1",
    );
  });

  it('handles escaped quotes inside string literals', () => {
    assert.equal(
      translatePgSql("SELECT * FROM t WHERE note = 'it''s ? fine' AND id = ?"),
      "SELECT * FROM t WHERE note = 'it''s ? fine' AND id = $1",
    );
  });

  it('translates the shared UTC timestamp expression', () => {
    const sql = "UPDATE enquiries SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?";
    assert.equal(
      translatePgSql(sql),
      'UPDATE enquiries SET updated_at = to_char(now() AT TIME ZONE \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"\') WHERE id = $1',
    );
  });

  it('keeps LIKE ... ESCAPE clauses intact', () => {
    const sql = "SELECT * FROM enquiries WHERE name LIKE ? ESCAPE '\\' LIMIT ?";
    assert.equal(translatePgSql(sql), "SELECT * FROM enquiries WHERE name LIKE $1 ESCAPE '\\' LIMIT $2");
  });

  it('handles COALESCE + strftime combined (updateForm)', () => {
    const sql =
      "UPDATE onboarding_forms SET submitted_at = COALESCE(submitted_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) WHERE id = ?";
    const out = translatePgSql(sql);
    assert.ok(out.includes("COALESCE(submitted_at, to_char(now() AT TIME ZONE 'UTC'"));
    assert.ok(out.endsWith('WHERE id = $1'));
  });

  it('handles CASE WHEN expressions with strftime defaults', () => {
    const sql =
      "UPDATE onboarding_forms SET opened_at = COALESCE(opened_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), status = CASE WHEN status IN ('not_sent', 'sent') THEN 'opened' ELSE status END WHERE id = ?";
    const out = translatePgSql(sql);
    assert.ok(out.includes("status = CASE WHEN status IN ('not_sent', 'sent') THEN 'opened' ELSE status END"));
    assert.ok(out.endsWith('WHERE id = $1'));
  });
});
