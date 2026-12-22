// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Helpers for the watcher state (data/state/seen.json).

// Reply counts per topic ({ topicId: count }), capped so seen.json does not grow forever.
// Topics visible in this read move to the end (most recent); then only the last `cap` entries are kept.
// A topic that was dropped and shows up again only costs one extra thread read: its messages are still
// filtered by the seen message IDs.
// Note: JavaScript objects put integer-like keys first. Chat topic IDs are not plain integers, so order is kept.
function capReplies(replies = {}, visibleTopics = [], cap = 200) {
  const out = { ...replies };
  for (const t of visibleTopics) {
    if (t && Object.prototype.hasOwnProperty.call(out, t)) { const v = out[t]; delete out[t]; out[t] = v; }
  }
  const keys = Object.keys(out);
  for (const k of keys.slice(0, Math.max(0, keys.length - cap))) delete out[k];
  return out;
}

module.exports = { capReplies };
