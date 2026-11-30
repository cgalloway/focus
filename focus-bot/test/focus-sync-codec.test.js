// Codec contract tests (no Todoist network). Must stay compatible with the PWA.
// Run: node test/focus-sync-codec.test.js
import assert from "node:assert/strict";
import { gunzipSync, gzipSync } from "node:zlib";

const MAGIC = "FS1:";
const MAGIC_RAW = "FS0:";

function encodeBlob(obj) {
  const json = JSON.stringify(obj);
  return MAGIC + gzipSync(Buffer.from(json, "utf8")).toString("base64");
}

function decodeBlob(text) {
  if (!text) return null;
  text = String(text).trim();
  if (text.startsWith(MAGIC_RAW)) return JSON.parse(text.slice(MAGIC_RAW.length));
  if (!text.startsWith(MAGIC)) return null;
  const buf = Buffer.from(text.slice(MAGIC.length), "base64");
  return JSON.parse(gunzipSync(buf).toString("utf8"));
}

const sample = {
  v: 1,
  devices: {},
  stats: {},
  elapsed: {},
  session: {
    at: 1000,
    by: "grok-bot",
    taskIds: ["a", "b"],
    currentIndex: 1,
    day: "2026-11-30",
  },
  goals: null,
  settings: null,
};

const enc = encodeBlob(sample);
assert.ok(enc.startsWith(MAGIC));
const dec = decodeBlob(enc);
assert.deepEqual(dec.session.taskIds, ["a", "b"]);
assert.equal(dec.session.by, "grok-bot");

const raw = MAGIC_RAW + JSON.stringify(sample);
assert.deepEqual(decodeBlob(raw).session.taskIds, ["a", "b"]);

console.log("focus-sync-codec: ok");
