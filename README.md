# magpie-merlin-auth

Magpie/OpenCode provider plugin for Merlin subscription accounts.

## Install from npm

```powershell
magpie plugin add magpie-merlin-auth
magpie plugin login merlin
```

## Install from GitHub

```powershell
magpie plugin add github:dqwnly/magpie-merlin-auth
magpie plugin login merlin
```

## Install from a local checkout

```powershell
magpie plugin add "C:\path\to\magpie-merlin-auth"
magpie plugin login merlin
```

The browser flow opens Merlin's normal `sign-in-from-desktop` page. During Magpie sign-in, the plugin temporarily takes ownership of `merlin://`, copies the returned callback URL to the Windows clipboard, and restores the previous handler after the callback is submitted or cancelled. This avoids core consuming the callback first while preserving core's handler outside Magpie login.

The plugin exchanges the callback code with Merlin, exchanges Merlin's custom token with Firebase, and lets Magpie refresh the resulting session.

The plugin sends `UNIFIED_CHAT` requests to Merlin's authenticated SSE endpoint and translates text responses to OpenAI-compatible chat completions. It requires Merlin's explicit `DONE` event, stops on quota or incomplete responses, and never falls back to another account or model.

Credentials remain in Magpie's plugin auth store. The plugin does not read core, Firefox, Edge, or Merlin desktop token files, and it does not import browser cookies.

Each installation signs in to its own Merlin subscription account. No credentials are bundled with the package.

## Supported behavior

- Text chat through Merlin's authenticated `UNIFIED_CHAT` SSE endpoint.
- Merlin model discovery and usage reporting through Magpie.
- Firebase access-token refresh through Magpie's plugin auth lifecycle.
- Historical tool-call and tool-result messages flattened into text context. Merlin itself remains text-only.
- Explicit failures for image input, unsupported content, and incomplete Merlin streams.

## Checks

```powershell
node --check index.mjs
node test.mjs
npm pack --dry-run
```

The Windows callback helper is included in the package because the login flow loads it at runtime.

The Magpie plugin contract is documented at https://usemagpie.ai/docs/plugins.
