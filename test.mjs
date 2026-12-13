import assert from "node:assert/strict"
import { _internal } from "./index.mjs"

assert.equal(_internal.callbackCode("merlin://auth?code=synthetic-code"), "synthetic-code")
assert.equal(_internal.callbackCode("core://auth/?code=synthetic-code"), "synthetic-code")
for (const value of [
  "https://auth?code=synthetic-code",
  "merlin://other?code=synthetic-code",
  "merlin://auth?code=short",
  "merlin://auth?code=one&code=two",
  "merlin://auth?code=bad%20code",
]) assert.throws(() => _internal.callbackCode(value))

const body = _internal.unifiedBody({
  model: "gpt-6.1-sol",
  messages: [{ role: "user", content: "ping" }],
  stream: false,
}, { accountId: "fixture-account" })
assert.equal(body.mode, "UNIFIED_CHAT")
assert.equal(body.model, "gpt-6.1-sol")
assert.equal(body.message.content, "ping")
assert.equal(body.metadata.merlinMagic, false)
assert.equal(body.metadata.webAccess, false)
assert.throws(() => _internal.unifiedBody({ model: "gpt-6.1-sol", messages: [{ role: "user", content: [{ type: "image_url" }] }] }, {}))
assert.equal(_internal.unifiedBody({ model: "gpt-6.1-sol", tools: [{}], messages: [{ role: "user", content: "ping" }] }, {}).message.content, "ping")

const models = _internal.modelDefs()
assert.equal(models["gpt-6.1-sol"].name, "GPT 6.1 Sol")
assert.ok(models["claude-haiku-5.5"].limit.context >= 1_000_000)
assert.deepEqual(_internal.allowedIds({ allowedModels: ["gpt-6.1-sol", "locked-model"] }), ["gpt-6.1-sol"])

assert.deepEqual(_internal.parseSseBlock("event: message\ndata: {\"data\":{\"type\":\"text\",\"text\":\"Hi\"}}"), { event: "message", data: { data: { type: "text", text: "Hi" } } })
console.log("PASS: Merlin Magpie plugin fixtures")

const history = _internal.unifiedBody({
  model: "gemini-4-hydrogen",
  tools: [{ type: "function", function: { name: "read" } }],
  messages: [
    { role: "user", content: "hi, what model are you" },
    { role: "assistant", content: null, tool_calls: [{ id: "call-1", type: "function", function: { name: "read", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "call-1", content: "tool output" },
  ],
}, { accountId: "fixture-account" })
assert.match(history.message.content, /Previous tool calls were not executed by Merlin/)
assert.match(history.message.content, /Previous tool result; Merlin cannot execute native tools/)
console.log("PASS: historical tool context is flattened without native execution")
