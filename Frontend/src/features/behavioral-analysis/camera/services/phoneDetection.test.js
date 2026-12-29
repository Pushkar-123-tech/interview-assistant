import assert from "node:assert/strict";
import test from "node:test";
import { classifyPhoneDetections } from "./phoneDetection.js";

test("phone detector requires a confident recognized phone label", () => {
  assert.deepEqual(classifyPhoneDetections([
    { categories: [{ categoryName: "cell phone", score: 0.72 }] },
    { categories: [{ categoryName: "book", score: 0.99 }] },
  ]), { detected: true, confidence: 0.72 });
});

test("phone detector rejects low-confidence and unrelated object predictions", () => {
  assert.deepEqual(classifyPhoneDetections([
    { categories: [{ categoryName: "mobile-phone", score: 0.4 }] },
    { categories: [{ categoryName: "remote", score: 0.98 }] },
  ]), { detected: false, confidence: 0.4 });
});

test("phone detector uses display names when category names are absent", () => {
  assert.deepEqual(classifyPhoneDetections([
    { categories: [{ displayName: "Smartphone", score: 0.8 }] },
  ]), { detected: true, confidence: 0.8 });
});
