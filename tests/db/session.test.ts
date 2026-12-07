import { afterAll, describe, expect, it } from "vitest";
import { loadViewer } from "@/server/viewer";
import { closeTestPool, HAS_DB, makeUser, withRollback } from "./fixtures";

describe.skipIf(!HAS_DB)("loadViewer", () => {
  afterAll(closeTestPool);

  it("프로필이 있으면 역할과 이름", () =>
    withRollback(async (db) => {
      const u = await makeUser(db, "setter", "출제자");
      expect(await loadViewer(db, u)).toEqual({ userId: u, role: "setter", displayName: "출제자" });
    }));

  it("프로필이 없으면 역할과 이름이 null", () =>
    withRollback(async (db) => {
      const u = await makeUser(db, null);
      expect(await loadViewer(db, u)).toEqual({ userId: u, role: null, displayName: null });
    }));
});
