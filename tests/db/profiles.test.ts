import { afterAll, describe, expect, it } from "vitest";
import { chooseRole } from "@/server/profiles";
import { closeTestPool, HAS_DB, makeUser, withRollback } from "./fixtures";
import type pg from "pg";

const roleOf = async (db: Pick<pg.PoolClient, "query">, id: string) =>
  (await db.query("SELECT role, display_name FROM qz_profiles WHERE user_id = $1", [id])).rows[0];

describe.skipIf(!HAS_DB)("chooseRole (공고 2.1절: 역할은 처음 정한 뒤 바꿀 수 없음)", () => {
  afterAll(closeTestPool);

  it("처음 한 번은 정할 수 있다", () =>
    withRollback(async (db) => {
      const u = await makeUser(db, null);
      const r = await chooseRole(db, u, { role: "player", displayName: "응시자A" });
      expect(r.ok).toBe(true);
      expect(await roleOf(db, u)).toEqual({ role: "player", display_name: "응시자A" });
    }));

  it("다시 정하려 하면 막힘, 역할은 그대로", () =>
    withRollback(async (db) => {
      const u = await makeUser(db, null);
      await chooseRole(db, u, { role: "player", displayName: "응시자A" });
      const r = await chooseRole(db, u, { role: "setter", displayName: "바꿈" });
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/^막힘/);
      expect(await roleOf(db, u)).toEqual({ role: "player", display_name: "응시자A" });
    }));

  it("setter·player가 아닌 역할은 막힘", () =>
    withRollback(async (db) => {
      const u = await makeUser(db, null);
      const r = await chooseRole(db, u, { role: "admin", displayName: "x" });
      expect(r.message).toMatch(/^막힘/);
      expect(await roleOf(db, u)).toBeUndefined();
    }));

  it("표시 이름이 비었거나 30자를 넘으면 막힘", () =>
    withRollback(async (db) => {
      const u = await makeUser(db, null);
      expect((await chooseRole(db, u, { role: "player", displayName: "   " })).message).toMatch(/^막힘/);
      expect((await chooseRole(db, u, { role: "player", displayName: "가".repeat(31) })).message).toMatch(/^막힘/);
      expect(await roleOf(db, u)).toBeUndefined();
    }));

  it("표시 이름의 앞뒤 공백은 지운다", () =>
    withRollback(async (db) => {
      const u = await makeUser(db, null);
      await chooseRole(db, u, { role: "setter", displayName: "  출제자X  " });
      expect((await roleOf(db, u)).display_name).toBe("출제자X");
    }));
});
