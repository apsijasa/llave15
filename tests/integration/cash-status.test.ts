import { randomUUID } from "node:crypto";
import { beforeEach, expect, it } from "vitest";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import type { AppDb } from "../../src/server/db/client.ts";
import { branches, users } from "../../src/server/db/schema.ts";
import {
  cashStatus,
  closeCashSession,
  openCashSession,
  setCashControl,
} from "../../src/server/taller/cash.ts";
import { createTestDb } from "../helpers/pglite.ts";
import type { TestDb } from "../helpers/pglite.ts";

const NOW = new Date("2026-11-14T15:00:00Z");
let test: TestDb;
let owner: SessionUser;

beforeEach(async () => {
  test = await createTestDb();
  const branchId = randomUUID();
  await test.db.insert(branches).values({ id: branchId, name: "Sucursal" });
  owner = { id: randomUUID(), branchId, role: "owner", name: "Dueña", email: "o@example.test" };
  await test.db.insert(users).values({ ...owner, passwordHash: "hash" });
  return () => test.close();
});

/** Una base que falla si alguien abre una transacción o pide un lock de fila. */
function lockFree(db: AppDb): AppDb {
  return new Proxy(db, {
    get(target, property) {
      if (property === "transaction") {
        return () => {
          throw new Error("cashStatus no debe abrir una transacción");
        };
      }
      return Reflect.get(target, property) as unknown;
    },
  });
}

it("cashStatus sigue a la caja: apagada, cerrada, abierta y cerrada otra vez", async () => {
  const status = () => cashStatus(lockFree(test.db), owner.branchId);
  expect(await status()).toEqual({ mode: "off" });
  await setCashControl(test.db, owner, { enabled: true }, NOW);
  expect(await status()).toEqual({ mode: "closed" });
  const opened = await openCashSession(test.db, owner, { openingCashClp: 10000 }, NOW);
  if (!opened.ok) throw new Error(opened.code);
  expect(await status()).toEqual({ mode: "open", sessionId: opened.sessionId });
  await closeCashSession(test.db, owner, { countedCashClp: 10000 }, NOW);
  expect(await status()).toEqual({ mode: "closed" });
});

it("cashStatus no ve la caja de otra sucursal", async () => {
  await setCashControl(test.db, owner, { enabled: true }, NOW);
  await openCashSession(test.db, owner, { openingCashClp: 10000 }, NOW);
  const otherBranch = randomUUID();
  await test.db.insert(branches).values({ id: otherBranch, name: "Otra" });
  expect(await cashStatus(test.db, otherBranch)).toEqual({ mode: "off" });
});

it("cashStatus trata una sucursal inexistente como caja apagada", async () => {
  expect(await cashStatus(test.db, randomUUID())).toEqual({ mode: "off" });
});
