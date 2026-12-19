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
assert.equal(models["gpt-6.1-sol"].tool_call, true)
assert.ok(models["claude-haiku-5.5"].limit.context >= 1_000_000)
assert.deepEqual(_internal.allowedIds({ allowedModels: ["gpt-6.1-sol", "locked-model"] }), ["gpt-6.1-sol"])

assert.deepEqual(_internal.parseSseBlock("event: message\ndata: {\"data\":{\"type\":\"text\",\"text\":\"Hi\"}}"), { event: "message", data: { data: { type: "text", text: "Hi" } } })

const writeTool = {
  type: "function",
  function: {
    name: "write_file",
    description: "Write a file on the local PC",
    parameters: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] },
  },
}

const withTools = _internal.unifiedBody({
  model: "gpt-6.1-sol",
  tools: [writeTool],
  tool_choice: "auto",
  messages: [{ role: "user", content: "create a file" }],
}, { accountId: "fixture-account" })
assert.match(withTools.message.content, /^USER:\ncreate a file/)
assert.match(withTools.message.content, /# Tool calling/)
assert.match(withTools.message.content, /"name":"write_file"/)
assert.match(withTools.message.content, /<tool_call>/)

const history = _internal.unifiedBody({
  model: "gemini-4-hydrogen",
  tools: [writeTool],
  messages: [
    { role: "system", content: "Be concise." },
    { role: "user", content: "hi, what model are you" },
    { role: "assistant", content: null, tool_calls: [{ id: "call-1", type: "function", function: { name: "write_file", arguments: "{\"path\":\"a.txt\",\"content\":\"hi\"}" } }] },
    { role: "tool", tool_call_id: "call-1", content: "tool output" },
    { role: "user", content: "continue" },
  ],
}, { accountId: "fixture-account" })
assert.match(history.message.content, /SYSTEM:\nBe concise\./)
assert.match(history.message.content, /<tool_call>\{"name":"write_file","arguments":\{"path":"a\.txt","content":"hi"\}\}<\/tool_call>/)
assert.match(history.message.content, /<tool_response name="write_file" call_id="call-1">\ntool output\n<\/tool_response>/)
assert.match(history.message.content, /# Tool calling/)
assert.equal(history.message.content.includes("cannot execute native tools"), false)

const options = _internal.toolOptions({ tools: [writeTool, { type: "function", function: { name: "read_file", parameters: { type: "object" } } }] })
assert.equal(options.enabled, true)
assert.equal(options.tools.length, 2)

const tagged = _internal.splitToolCalls(
  'Checking the file.\n<tool_call>{"name":"write_file","arguments":{"path":"C:\\\\temp\\\\a.txt","content":"hello"}}</tool_call>',
  options,
)
assert.equal(tagged.content, "Checking the file.")
assert.equal(tagged.toolCalls.length, 1)
assert.equal(tagged.toolCalls[0].type, "function")
assert.match(tagged.toolCalls[0].id, /^call_[0-9a-f]{24}$/)
assert.equal(tagged.toolCalls[0].function.name, "write_file")
assert.deepEqual(JSON.parse(tagged.toolCalls[0].function.arguments), { path: "C:\\temp\\a.txt", content: "hello" })

const multiple = _internal.splitToolCalls(
  '<tool_call>{"name":"read_file","arguments":{"path":"a"}}</tool_call>\n<tool_call>{"name":"write_file","arguments":{"path":"b","content":"c"}}</tool_call>',
  options,
)
assert.equal(multiple.content, "")
assert.equal(multiple.toolCalls.length, 2)
assert.deepEqual(multiple.toolCalls.map((call) => call.function.name), ["read_file", "write_file"])

const fenced = _internal.splitToolCalls('```json\n{"name":"write_file","arguments":{"path":"x","content":"y"}}\n```', options)
assert.equal(fenced.toolCalls.length, 1)
assert.equal(fenced.toolCalls[0].function.name, "write_file")

const direct = _internal.splitToolCalls('{"name":"read_file","arguments":{"path":"x"}}', options)
assert.equal(direct.toolCalls.length, 1)

const unknown = _internal.splitToolCalls('<tool_call>{"name":"delete_everything","arguments":{}}</tool_call>', options)
assert.equal(unknown.toolCalls.length, 0)
assert.match(unknown.content, /delete_everything/)

const forcedOptions = _internal.toolOptions({ tools: [writeTool], tool_choice: { type: "function", function: { name: "write_file" } } })
assert.match(_internal.toolInstructions(forcedOptions), /You must call the tool "write_file"/)
assert.equal(_internal.splitToolCalls('<tool_call>{"name":"write_file","arguments":{"path":"a","content":"b"}}</tool_call>', forcedOptions).toolCalls.length, 1)

console.log("PASS: Merlin Magpie plugin fixtures")
