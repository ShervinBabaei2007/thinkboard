// Run with `npm test` in backend/. No database or Upstash account needed: the limiter is faked, and Mongoose
// validates a note before it would ever reach the database.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { createNote } from "../src/controllers/notesController.js";
import { clientIp, createRateLimiter } from "../src/middleware/rateLimiter.js";

const response = () => {
  const res = { statusCode: 200, body: undefined };
  res.status = (code) => ((res.statusCode = code), res);
  res.json = (body) => ((res.body = body), res);
  return res;
};

// A sliding window like Upstash's, kept in memory: `max` requests per key.
const fakeLimiter = (max) => {
  const counts = new Map();
  return {
    keys: counts,
    limit: async (key) => {
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { success: counts.get(key) <= max };
    },
  };
};

const visit = async (middleware, ip) => {
  const res = response();
  let passed = false;
  await middleware({ headers: { "x-forwarded-for": `${ip}, 10.0.0.1` }, ip: "10.0.0.1" }, res, () => (passed = true));
  return passed ? 200 : res.statusCode;
};

afterEach(() => delete process.env.VERCEL);

test("one visitor using up their requests does not block another visitor", async () => {
  process.env.VERCEL = "1";
  const limiter = fakeLimiter(3);
  const middleware = createRateLimiter(limiter);

  for (let i = 0; i < 3; i++) assert.equal(await visit(middleware, "203.0.113.5"), 200);
  assert.equal(await visit(middleware, "203.0.113.5"), 429);
  assert.equal(await visit(middleware, "198.51.100.7"), 200);
  assert.deepEqual([...limiter.keys.keys()], ["notes:203.0.113.5", "notes:198.51.100.7"]);
});

test("x-forwarded-for is only trusted on Vercel, where the platform sets it", () => {
  const req = { headers: { "x-forwarded-for": "203.0.113.5" }, ip: "127.0.0.1" };
  assert.equal(clientIp(req), "127.0.0.1");
  process.env.VERCEL = "1";
  assert.equal(clientIp(req), "203.0.113.5");
});

test("without Upstash configured, every request passes", async () => {
  assert.equal(await visit(createRateLimiter(null), "203.0.113.5"), 200);
});

test("a note without a title is a 400 that names the field, not a 500", async () => {
  const res = response();
  await createNote({ body: { content: "no title" } }, res);
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body.fields, ["title"]);
});
