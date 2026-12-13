import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { unlinkSync } from "node:fs"
import { tmpdir } from "node:os"


const PROVIDER = "merlin"
function reg(command, args) {
  const result = spawnSync(command, args, { windowsHide: true, encoding: "utf8" })
  if (result.status !== 0) throw new Error("Could not prepare the Merlin callback handler")
}
function callbackHandler() {
  if (process.platform !== "win32") return { restore() {} }
  const key = "HKCU\\Software\\Classes\\merlin"
  const backup = `${tmpdir()}\\magpie-merlin-${process.pid}-${Date.now()}.reg`
  const exported = spawnSync("reg.exe", ["export", key, backup, "/y"], { windowsHide: true, encoding: "utf8" }).status === 0
  const helperPath = fileURLToPath(new URL("./merlin-callback-copy.ps1", import.meta.url))
  const powershell = `${process.env.SystemRoot || "C:\\Windows"}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
  const command = `"${powershell}" -NoProfile -STA -ExecutionPolicy Bypass -File "${helperPath}" "%1"`
  reg("reg.exe", ["add", key, "/ve", "/d", "URL:Merlin callback", "/f"])
  reg("reg.exe", ["add", key, "/v", "URL Protocol", "/d", "", "/f"])
  reg("reg.exe", ["add", `${key}\\shell\\open\\command`, "/ve", "/d", command, "/f"])
  let restored = false
  return { restore() {
    if (restored) return
    restored = true
    try { reg("reg.exe", ["delete", key, "/f"]) } catch {}
    try { if (exported) reg("reg.exe", ["import", backup]) } catch {}
    try { unlinkSync(backup) } catch {}
  } }
}

const PROVIDER_NAME = "Merlin"
const WEBSITE = "https://www.getmerlin.in"
const API = `${WEBSITE}/arcane/api`
const LOGIN = `${WEBSITE}/sign-in-from-desktop`
const FIREBASE_KEY = "AIzaSyAvCgtQ4XbmlQGIynDT-v_M8eLaXrKmtiM"
const FIREBASE_SIGNIN = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${FIREBASE_KEY}`
const FIREBASE_REFRESH = `https://securetoken.googleapis.com/v1/token?key=${FIREBASE_KEY}`
const CLIENT_VERSION = "desktop-1.6.8"
const NPM = "@ai-sdk/openai-compatible"
const MAX_CALLBACK = 16 * 1024
const MAX_BODY = 2 * 1024 * 1024
const MAX_STREAM = 8 * 1024 * 1024

const MODEL_DEFS = [
  ["claude-haiku-5.5", "Claude Haiku 5.5", 1_000_000, 128_000, true],
  ["deepseek-v4-flash", "DeepSeek v4.1 Flash", 1_000_000, 100_000, false],
  ["gemini-3.8-flash", "Gemini 3.8 Flash", 1_000_000, 65_536, true],
  ["gemini-4-argon", "Gemini 4 Argon", 1_000_000, 65_536, true],
  ["gemini-4-carbon", "Gemini 4 Carbon", 1_000_000, 65_536, true],
  ["gemini-4-hydrogen", "Gemini 4 Hydrogen", 1_000_000, 65_536, true],
  ["glm-5.3-flash", "GLM 5.3 Flash", 1_000_000, 100_000, false],
  ["gpt-6-luna", "GPT 6 Luna", 1_000_000, 128_000, false],
  ["gpt-6.1-sol", "GPT 6.1 Sol", 1_000_000, 128_000, true],
  ["gpt-6.1-terra", "GPT 6.1 Terra", 1_000_000, 128_000, true],
  ["minimax-m3", "MiniMax M3", 1_000_000, 100_000, true],
  ["minimax-m3.1-flash", "MiniMax M3.1 Flash", 1_000_000, 100_000, true],
  ["qwen-4-max", "Qwen 4 Max", 1_000_000, 100_000, true],
]

const modelDefs = () => Object.fromEntries(MODEL_DEFS.map(([id, name, context, output, reasoning]) => [id, {
  name,
  limit: { context, output },
  reasoning,
  tool_call: false,
  modalities: { input: ["text"], output: ["text"] },
}]))

const knownModel = (id) => {
  const hit = MODEL_DEFS.find(([key]) => key === id)
  if (hit) {
    const [, name, context, output, reasoning] = hit
    return { name, limit: { context, output }, reasoning, tool_call: false, modalities: { input: ["text"], output: ["text"] } }
  }
  return { name: id, limit: { context: 1_000_000, output: 64_000 }, reasoning: true, tool_call: false, modalities: { input: ["text"], output: ["text"] } }
}

function headerVersion() { return CLIENT_VERSION }
function stripBearer(value) { return String(value ?? "").trim().replace(/^Bearer\s+/i, "").trim() }
function accessOf(auth) { return auth?.access ?? auth?.access_token ?? auth?.id_token ?? "" }
function refreshOf(auth) { return auth?.refresh ?? auth?.refresh_token ?? "" }
function token(value, name) {
  const out = stripBearer(value)
  if (!out || out.length > 32768 || /[\r\n]/.test(out)) throw new Error(`Merlin returned an invalid ${name}`)
  return out
}
function expiry(value) {
  const seconds = Number(value)
  if (!Number.isFinite(seconds) || seconds < 60 || seconds > 604800) throw new Error("Merlin returned an invalid token expiry")
  return Date.now() + seconds * 1000
}
function jsonResponse(text, stage) {
  try { return JSON.parse(text) } catch { throw new Error(`${stage} returned invalid JSON`) }
}
async function jsonFetch(url, init, stage) {
  const response = await fetch(url, { redirect: "manual", ...init })
  const text = await response.text()
  if (!response.ok) throw new Error(`${stage} returned HTTP ${response.status}`)
  if (text.length > MAX_BODY) throw new Error(`${stage} response was too large`)
  return jsonResponse(text, stage)
}

function callbackCode(value) {
  const raw = String(value ?? "").trim()
  if (!raw || raw.length > MAX_CALLBACK) throw new Error("Paste the Merlin callback URL or code")
  if (raw.includes("://") && !/^(merlin|core):\/\//i.test(raw)) throw new Error("The Merlin callback URL is invalid")
  if (/^(merlin|core):\/\//i.test(raw)) {
    const url = new URL(raw)
    if (!/^(merlin|core):$/.test(url.protocol) || url.hostname !== "auth" || !["", "/"].includes(url.pathname) || url.hash) {
      throw new Error("The Merlin callback URL is invalid")
    }
    const values = url.searchParams.getAll("code")
    if (values.length !== 1) throw new Error("The Merlin callback URL has no single code")
    return callbackCode(values[0])
  }
  if (raw.length < 8 || raw.length > 8192 || /[\s"'\\]/.test(raw)) throw new Error("The Merlin callback code is invalid")
  return raw
}

async function exchange(code, signal) {
  const exchange = await jsonFetch(`${API}/v2/desktop/auth`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-merlin-version": headerVersion() },
    body: JSON.stringify({ code }),
    signal,
  }, "Merlin sign-in exchange")
  const data = exchange?.data
  const customToken = token(data?.customToken, "custom token")
  const firebase = await jsonFetch(FIREBASE_SIGNIN, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: customToken, returnSecureToken: true }),
    signal,
  }, "Firebase sign-in")
  const user = data?.user ?? {}
  const accountId = String(user.uid ?? user.id ?? user.userId ?? user.email ?? firebase.localId ?? "merlin").slice(0, 320)
  return {
    type: "success",
    access: token(firebase.idToken, "access token"),
    refresh: token(firebase.refreshToken, "refresh token"),
    expires: expiry(firebase.expiresIn),
    accountId,
    email: typeof user.email === "string" ? user.email.slice(0, 320) : undefined,
    name: typeof user.displayName === "string" ? user.displayName.slice(0, 160) : undefined,
  }
}

async function refresh(auth, signal) {
  const data = await jsonFetch(FIREBASE_REFRESH, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(token(refreshOf(auth), "refresh token"))}`,
    signal,
  }, "Firebase refresh")
  return {
    access: token(data.id_token, "access token"),
    refresh: token(data.refresh_token ?? auth.refresh, "refresh token"),
    expires: expiry(data.expires_in),
  }
}

function parseIds(value, out = new Set()) {
  if (typeof value === "string" && /^[a-z0-9][a-z0-9._:/-]{1,159}$/i.test(value)) out.add(value)
  else if (Array.isArray(value)) for (const item of value) parseIds(item, out)
  else if (value && typeof value === "object") for (const item of Object.values(value)) parseIds(item, out)
  return out
}
async function apiGet(path, auth, signal) {
  return jsonFetch(`${API}${path}`, {
    headers: { accept: "application/json", authorization: `Bearer ${token(accessOf(auth), "access token")}`, "x-merlin-version": headerVersion() },
    signal,
  }, `Merlin ${path}`)
}
async function statusData(auth, signal) {
  const payload = await apiGet("/v1/user/status", auth, signal)
  return payload?.data ?? payload
}

function transcript(messages) {
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 256) throw new Error("messages must be a non-empty array")
  let length = 0
  const parts = []
  for (const message of messages) {
    const role = message?.role
    if (!["system", "user", "assistant", "tool"].includes(role)) throw new Error("Unsupported message role")
    let text
    if (message.tool_calls) text = `[Previous tool calls were not executed by Merlin.]\n${JSON.stringify(message.tool_calls)}`
    else if (role === "tool") text = `[Previous tool result; Merlin cannot execute native tools.]\n${String(message.content ?? "")}`
    else if (typeof message.content === "string") text = message.content
    else if (Array.isArray(message.content)) {
      text = message.content.map((part) => {
        if (part?.type !== "text" || typeof part.text !== "string") throw new Error("Only text content is supported")
        return part.text
      }).join("\n")
    } else throw new Error("Text message content is required")
    length += text.length
    if (length > 1_048_576) throw new Error("Conversation text exceeds 1 MiB")
    parts.push(`${role.toUpperCase()}:\n${text}`)
  }
  return parts.join("\n\n")
}

function unifiedBody(body, auth) {
  const model = String(body?.model ?? "").replace(/^merlin\//, "")
  if (!/^[a-z0-9][a-z0-9._:/-]{1,159}$/i.test(model)) throw new Error("A valid Merlin model is required")
  const chatId = crypto.randomUUID()
  const messages = Array.isArray(body?.messages) ? body.messages : []
  const content = messages.length === 1 && messages[0]?.role === "user" && typeof messages[0]?.content === "string" ? messages[0].content : transcript(messages)
  return {
    mode: "UNIFIED_CHAT",
    model,
    chatId,
    attachments: [],
    language: "AUTO",
    message: { id: crypto.randomUUID(), childId: crypto.randomUUID(), parentId: crypto.randomUUID(), context: "", content },
    metadata: { noTask: true, isWebpageChat: false, deepResearch: false, webAccess: false, proFinderMode: false, mcpConfig: { isEnabled: false }, merlinMagic: false },
    gravity_context: { sessionId: chatId, user: { id: auth.accountId ?? "magpie" }, device: { ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0", browser: "web", device_type: "desktop", os: "windows", timezone: "America/Chicago", locale: "en-US", language: "AUTO", screen_width: 2752, screen_height: 1548, viewport_width: 2037, viewport_height: 1319, platform: "Win32" } },
  }
}
async function* unifiedEvents(body) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let split
    while ((split = buffer.search(/\r?\n\r?\n/)) !== -1) {
      const block = buffer.slice(0, split)
      buffer = buffer.slice(split + (buffer[split] === "\r" ? 4 : 2))
      const event = parseSseBlock(block)
      if (event) yield event
    }
  }
  buffer += decoder.decode()
  if (buffer.trim()) {
    const event = parseSseBlock(buffer)
    if (event) yield event
  }
}
function parseSseBlock(block) {
  let event = "message"
  const data = []
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith("event:")) event = line.slice(6).trim()
    else if (line.startsWith("data:")) data.push(line.slice(5).trimStart())
  }
  if (!data.length) return null
  try { return { event, data: JSON.parse(data.join("\n")) } } catch { return null }
}function textFrom(event) {
  return event.event === "message" && event.data?.data?.type === "text" && typeof event.data.data.text === "string" ? event.data.data.text : ""
}
function isDone(event) { return event.event === "message" && event.data?.status === "system" && event.data?.data?.eventType === "DONE" }
function isQuota(event) {
  const text = JSON.stringify(event.data ?? {}).toLowerCase()
  return /quota exceeded|rate limit exceeded|top up to continue|fair use limit reached/.test(text)
}
function tokenUsage(event) {
  if (event.event !== "turnUsage") return null
  const totals = event.data?.totals ?? {}
  const input = Number(totals.input ?? totals.inputTokens ?? totals.prompt_tokens)
  const output = Number(totals.output ?? totals.outputTokens ?? totals.completion_tokens)
  return Number.isFinite(input) && Number.isFinite(output) ? { prompt_tokens: input, completion_tokens: output, total_tokens: input + output } : null
}
function openaiChunk(id, created, model, delta, finishReason = null) {
  return `data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta, finish_reason: finishReason }] })}\n\n`
}

async function merlinFetch(getAuth, input, init) {
  const auth = await getAuth()
  if (!auth || auth.type !== "oauth") return new Response(JSON.stringify({ error: { message: "Merlin sign-in required" } }), { status: 401, headers: { "content-type": "application/json", "x-magpie-sign-in": "expired" } })
  let body
  try { body = JSON.parse(typeof init?.body === "string" ? init.body : new TextDecoder().decode(init?.body)) } catch { return new Response(JSON.stringify({ error: { message: "Merlin plugin received invalid JSON" } }), { status: 400, headers: { "content-type": "application/json" } }) }
  const unified = unifiedBody(body, auth)
  const upstream = await fetch(`${API}/v2/thread/unified`, {
    method: "POST",
    headers: { accept: "text/event-stream", "content-type": "application/json", authorization: `Bearer ${token(accessOf(auth), "access token")}`, "x-merlin-version": headerVersion(), "x-request-timestamp": String(Date.now()), origin: WEBSITE, referer: `${WEBSITE}/chat` },
    body: JSON.stringify(unified),
    signal: init?.signal,
  })
  if (upstream.status === 401) {
    const headers = new Headers(upstream.headers); headers.set("x-magpie-sign-in", "expired")
    return new Response(upstream.body, { status: 401, headers })
  }
  if (!upstream.ok) return upstream
  if (!upstream.body) return new Response(JSON.stringify({ error: { message: "Merlin returned an empty response" } }), { status: 502, headers: { "content-type": "application/json" } })
  const id = `chatcmpl-${crypto.randomUUID()}`
  const created = Math.floor(Date.now() / 1000)
  const model = String(body.model ?? unified.model)
  const pieces = []
  let usage = null
  let done = false
  const eventNames = new Set()
  let messageEvents = 0
  let textEvents = 0
  const errorHints = []
  for await (const event of unifiedEvents(upstream.body)) {
    eventNames.add(event.event)
    if (event.event === "message") messageEvents++
    if (event.event === "error") errorHints.push(JSON.stringify({status:event.data?.status,code:event.data?.code,message:event.data?.message,error:event.data?.error}).slice(0,500))
    if (isQuota(event)) return new Response(JSON.stringify({ error: { message: "Merlin refused the request because of quota" } }), { status: 429, headers: { "content-type": "application/json" } })
    const piece = textFrom(event); if (piece) { pieces.push(piece); textEvents++ }
    const nextUsage = tokenUsage(event); if (nextUsage) usage = nextUsage
    if (isDone(event)) done = true
  }
  if (!done || !pieces.join("")) return new Response(JSON.stringify({ error: { message: `Merlin returned an incomplete response (done=${done}, text=${pieces.join("").length}, chunks=${pieces.length}, textEvents=${textEvents}, messageEvents=${messageEvents}, events=${[...eventNames].join("|")}, errors=${errorHints.join(" || ")})` } }), { status: 502, headers: { "content-type": "application/json" } })
  const answer = pieces.join("")
  if (body.stream === false) {
    const result = { id, object: "chat.completion", created, model, choices: [{ index: 0, message: { role: "assistant", content: answer }, finish_reason: "stop" }] }
    if (usage) result.usage = usage
    return new Response(JSON.stringify(result), { status: 200, headers: { "content-type": "application/json" } })
  }
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(openaiChunk(id, created, model, { content: answer }))); controller.enqueue(new TextEncoder().encode(openaiChunk(id, created, model, {}, "stop"))); controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n")); controller.close() } })
  return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" } })
}

function modelMap(ids) { return Object.fromEntries(ids.map((id) => [id, knownModel(id)])) }
function allowedIds(data) {
  const candidates = [data?.allowedModels, data?.desktop?.allowedModels, data?.features?.desktop?.allowedModels, data?.modelsWithoutTopUp]
  const ids = new Set()
  for (const value of candidates) for (const id of parseIds(value)) if (MODEL_DEFS.some(([known]) => known === id)) ids.add(id)
  return [...ids]
}
function usageWindow(window, name) {
  if (!window || typeof window !== "object") return null
  const used = Number(window.used)
  const resetsAt = window.resetsAt ?? (window.resetSecs ? new Date(Date.now() + Number(window.resetSecs) * 1000).toISOString() : undefined)
  return { name, ...(Number.isFinite(used) ? { used } : {}), ...(resetsAt ? { resetsAt } : {}) }
}

export default async function MerlinPlugin({ client, magpie } = {}) {
  return {
    config: async (cfg) => {
      cfg.provider ??= {}
      cfg.provider[PROVIDER] ??= { name: PROVIDER_NAME, npm: NPM, api: API + "/v1", models: modelDefs() }
    },
    auth: {
      provider: PROVIDER,
      icon: "https://www.getmerlin.in/favicon.ico",
      methods: [{
        type: "oauth",
        label: "Sign in with Merlin",
        authorize: async (_inputs, { signal } = {}) => {
          const handler = callbackHandler()
          signal?.addEventListener("abort", () => handler.restore(), { once: true })
          return {
            url: LOGIN,
            instructions: "Sign in in the browser. Merlin returns a merlin:// callback; it is copied to the clipboard automatically. Paste it here.",
            method: "code",
            async callback(value, options = {}) {
              try { return await exchange(callbackCode(value), options.signal ?? signal) }
              finally { handler.restore() }
            },
          }
        },
      }],
      refresh: async (auth, _provider, { signal } = {}) => refresh(auth, signal),
      loader: async (getAuth) => ({ baseURL: API + "/v1", fetch: (input, init) => merlinFetch(getAuth, input, init) }),
      usage: async (getAuth, _provider, { signal } = {}) => {
        try {
          const auth = await getAuth(); const data = await statusData(auth, signal)
          const desktop = data?.desktop ?? data?.features?.desktop
          const window = desktop?.monthly ?? desktop?.weekly
          const parsed = usageWindow(window, desktop?.monthly ? "Monthly" : "Weekly")
          return { plan: data?.userPlan, user: auth.email ?? auth.accountId ?? auth.user?.email, overage: data?.overage, windows: parsed ? [parsed] : [] }
        } catch (error) { return { error: error instanceof Error ? error.message : "Merlin usage unavailable", windows: [] } }
      },
    },
    provider: {
      id: PROVIDER,
      async models(provider, { auth } = {}) {
        if (!auth) return provider.models
        try {
          const ids = allowedIds(await statusData(auth))
          return ids.length ? modelMap(ids) : provider.models
        } catch { return provider.models }
      },
    },
  }
}

export const _internal = { callbackCode, parseSseBlock, unifiedBody, modelDefs, allowedIds, unifiedEvents, textFrom, isDone, tokenUsage }
