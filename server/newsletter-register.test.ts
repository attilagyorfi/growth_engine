/**
 * Regisztráció hírlevél-hozzájárulással: a feliratkozó a newsletter_subscribers
 * táblába kerül (a törölt leads helyett), kisbetűs e-maillel, duplikáció nélkül.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const fake = vi.hoisted(() => ({ inserts: [] as { table: any; values: any; onDup?: any }[] }));

vi.mock("./db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./db")>();
  const db = {
    insert: (table: any) => ({
      values: (values: any) => {
        const rec: { table: any; values: any; onDup?: any } = { table, values };
        fake.inserts.push(rec);
        return { onDuplicateKeyUpdate: async (opts: any) => { rec.onDup = opts; } };
      },
    }),
  };
  return { ...actual, getDb: vi.fn(async () => db) };
});
vi.mock("./authDb", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./authDb")>();
  return {
    ...actual,
    getAppUserByEmail: vi.fn(async () => null),
    createAppUser: vi.fn(async (u: any) => ({ ...u, onboardingCompleted: false })),
  };
});
vi.mock("./email", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./email")>();
  return {
    ...actual,
    sendWelcomeEmail: vi.fn(async () => {}),
    sendAdminApprovalNeededEmail: vi.fn(async () => {}),
  };
});

import { appRouter } from "./routers";
import { newsletterSubscribers } from "../drizzle/schema";
import type { TrpcContext } from "./_core/context";

const caller = () => appRouter.createCaller({
  appUser: null,
  req: { protocol: "https", headers: {}, socket: { remoteAddress: `10.0.0.${Math.floor(Math.random() * 250)}` } },
  res: { clearCookie: () => {}, cookie: () => {}, setHeader: () => {} },
} as unknown as TrpcContext);

beforeEach(() => { fake.inserts = []; });

describe("regisztráció → hírlevél-feliratkozó", () => {
  it("hozzájárulással a newsletter_subscribers táblába ír, kisbetűs e-maillel", async () => {
    await caller().appAuth.register({ email: "Uj.Ember@Example.test", password: "jelszo12345", name: "Új Ember", newsletterConsent: true });
    expect(fake.inserts).toHaveLength(1);
    expect(fake.inserts[0].table).toBe(newsletterSubscribers);
    expect(fake.inserts[0].values).toMatchObject({ email: "uj.ember@example.test", name: "Új Ember", source: "regisztráció" });
    expect(fake.inserts[0].onDup).toBeDefined();
  });

  it("hozzájárulás nélkül nem ír semmit", async () => {
    await caller().appAuth.register({ email: "masik@example.test", password: "jelszo12345", newsletterConsent: false });
    expect(fake.inserts).toHaveLength(0);
  });
});
