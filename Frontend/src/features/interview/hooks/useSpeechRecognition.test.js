import assert from "node:assert/strict";
import test from "node:test";
import { reconcileSpeechResults } from "./useSpeechRecognition.js";

const result = (transcript, isFinal) => Object.assign(
  [{ transcript }],
  { isFinal },
);

test("reconciles changed speech results without duplicating stable segments", () => {
  const stable = { text: "I can", isFinal: true };
  const interim = { text: "say", isFinal: false };
  const updated = reconcileSpeechResults(
    [stable, interim],
    [result("I can", true), result("say it", true), result("clearly", false)],
    1,
  );

  assert.deepEqual(updated, [
    stable,
    { text: "say it", isFinal: true },
    { text: "clearly", isFinal: false },
  ]);
});

test("replaces a provisional segment when speech recognition finalizes it", () => {
  const interim = reconcileSpeechResults([], [result("turn on", false)], 0);
  const finalized = reconcileSpeechResults(
    interim,
    [result("turn on the light", true)],
    0,
  );

  assert.deepEqual(finalized, [{ text: "turn on the light", isFinal: true }]);
});
