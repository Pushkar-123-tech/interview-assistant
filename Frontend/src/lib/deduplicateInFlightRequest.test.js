import assert from "node:assert/strict";
import { test } from "node:test";
import { deduplicateInFlightRequest } from "./deduplicateInFlightRequest.js";

test("shares identical requests while one is in flight", async () => {
  const requests = new Map();
  let resolveRequest;
  let executions = 0;
  const execute = () => {
    executions += 1;
    return new Promise((resolve) => {
      resolveRequest = resolve;
    });
  };

  const first = deduplicateInFlightRequest(requests, "same", execute);
  const second = deduplicateInFlightRequest(requests, "same", execute);

  assert.strictEqual(first, second);
  await Promise.resolve();
  resolveRequest("result");
  assert.equal(await first, "result");
  assert.equal(executions, 1);
  assert.equal(requests.size, 0);
});

test("allows a new request after the previous request settles", async () => {
  const requests = new Map();
  let executions = 0;
  const execute = async () => {
    executions += 1;
    return executions;
  };

  assert.equal(await deduplicateInFlightRequest(requests, "same", execute), 1);
  assert.equal(await deduplicateInFlightRequest(requests, "same", execute), 2);
});

test("clears failed requests so callers can retry", async () => {
  const requests = new Map();
  let executions = 0;
  const execute = async () => {
    executions += 1;
    if (executions === 1) throw new Error("temporary failure");
    return "recovered";
  };

  await assert.rejects(
    deduplicateInFlightRequest(requests, "same", execute),
    /temporary failure/,
  );
  assert.equal(await deduplicateInFlightRequest(requests, "same", execute), "recovered");
});
