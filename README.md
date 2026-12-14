# ai-mail-butler-vuejs
Vue 3 landing page for AI Mail Butler. Requires Node.js 24+.

```sh
npm ci
npm run dev
```

`npm run build` type-checks the Vue components and builds the production bundle. The landing page's sample chat runs entirely in the browser and does not use any linked mailbox.

The starter uses Vue Router, Pinia, and TanStack Vue Query. See [the project conventions](AGENTS.md) for where route, client, and server state belong. For production hosting, serve `index.html` for frontend routes that don't match a static file.

## Google sign-in and sessions

1. Set up `ai-mail-butler-api-v2` and its auth database using the backend README. In the **backend** environment, set `BETTER_AUTH_URL` to the browser's public app origin and `BETTER_AUTH_ERROR_PATH=/sign-in`. Register `<public app origin>/api/auth/callback/google` in your Google OAuth web client. Restart the backend on port `3000`.
2. Run `npm run dev` in this repo and open `<public app origin>/sign-in`. Vite forwards `/api/auth/` and `/api/mail-butler/` to the backend without rewriting the paths. If the API listens elsewhere, set `AUTH_API_TARGET` in the frontend's `.env.local`. Use the exact configured public origin in the browser; don't swap `localhost` for `127.0.0.1`.
3. Continue with Google. The dashboard should show your account and still show it after a reload. Sign out and revisit `/dashboard`; it should send you to sign-in. This is identity-only sign-in; it does not connect Gmail.

### Using one ngrok URL for the app and Composio

The public tunnel must point to **Vite**, not port `3000`: Vite serves `/sign-in` and forwards both `/api/auth/*` and `/api/mail-butler/*` to the local API. For the assigned ngrok origin `https://octavio-nitrosylsulfuric-unforensically.ngrok-free.dev`:

1. Set `BETTER_AUTH_URL=https://octavio-nitrosylsulfuric-unforensically.ngrok-free.dev` and `BETTER_AUTH_ERROR_PATH=/sign-in` in the **backend** environment; restart the API. Keep the existing `BETTER_AUTH_SECRET` unchanged so existing sessions are not invalidated by a secret rotation.
2. Add `https://octavio-nitrosylsulfuric-unforensically.ngrok-free.dev/api/auth/callback/google` as an authorized redirect URI in the Google OAuth web client used by Better Auth. If using Composio's Google/Gmail auth config, configure its own Google OAuth redirect URI separately as shown by Composio; it is not the Better Auth callback.
3. Set `APP_PUBLIC_URL=https://octavio-nitrosylsulfuric-unforensically.ngrok-free.dev` in this frontend's `.env.local`, then run `npm run dev`. Leave `AUTH_API_TARGET` unset if the API is at `http://localhost:3000`; otherwise point it at the API's **local** address, not the public tunnel (which would loop back through Vite).
4. Stop the ngrok tunnel currently forwarding port `3000` and start it against Vite: `ngrok http 5173 --url https://octavio-nitrosylsulfuric-unforensically.ngrok-free.dev`. Use this HTTPS URL in the browser; the tunnel URL should serve `/sign-in`, while `/api/auth/get-session` should return `401` until sign-in. In the Composio project's **OAuth user verification** setting, save `https://octavio-nitrosylsulfuric-unforensically.ngrok-free.dev/gmail/callback`. Replace any old URL ending in `/api/mail-butler/gmail/callback`. Keep the same browser session through the connection flow.

Changing `BETTER_AUTH_URL` changes the origin used for Composio account identity in the backend; previously linked Gmail connections may need to be disconnected under the old origin and linked again. Never expose Vite's development server beyond a trusted temporary tunnel without considering who can access it.

### Verify one Gmail mailbox

1. Run API v2 with its auth and Gmail database migrations applied, `MAIL_BUTLER_GMAIL_ENABLED=true`, and `COMPOSIO_API_KEY`, `COMPOSIO_GMAIL_AUTH_CONFIG_ID` and encryption keys configured **on the server only**. For loopback local development, also opt in with `MAIL_BUTLER_LOCAL_GMAIL=true`; leave that local flag unset or false in production. Use the same public HTTPS origin for your app session and Composio post-connect callback as described above.
2. Sign in and open `/settings/gmail`. To verify cancellation, click **Connect Gmail**, return to Settings → Gmail before approving, then select **Cancel link**. Wait for **Connect Gmail** to be available again.
3. Read the permission and privacy disclosure before **Connect Gmail**, then approve the intended mailbox. Verified linking enables agent access automatically; no second enable step is needed. The callback refreshes persisted access through `GET /gmail/agent-access` without sending a grant PUT, then opens **Settings → Gmail** and checks the connection. Check that **Connected** shows the mailbox you approved. If the address is unverified, refresh rather than assuming it matches your sign-in email.
4. Select **Disconnect Gmail** and refresh. The panel should show no connected mailbox and you should still be signed in. If prompted, confirm the grant was removed in Google Account settings. If the app reports removal is unconfirmed, follow its guidance and use **Retry disconnect** rather than starting another link.

The email access switch is an optional pause/opt-out. Turning it off must stay off after linking another mailbox; enable it explicitly to resume. Legacy disabled users also stay off after migration. Linking or cancelling an unfinished link must not grant access. Requests are not automatically retried; after an uncertain outcome, refresh status before trying again.

Access covers supported linked Gmail reads and writes without individual confirmation, including sends, replies, forwards, drafts, labels, spam and reversible Trash. User-requested attachment analysis uses local extraction/OCR; bounded extracted text, mailbox results and summaries can go to OpenRouter and the selected eligible model/provider and persist in PostgreSQL history. Original attachment bytes/images are not sent to the model by analysis. Retained history may be sent to newly selected valid configured models/providers without another approval. Off stops future access, not already dispatched writes, and does not erase history or revoke Google's connection. Live Gmail/OpenRouter acceptance must be run by the user; local stubbed HTTP checks do not prove provider behavior.

In production, proxy `/api/auth/*` and `/api/mail-butler/*` to the backend **before** the SPA fallback, preserving the public origin, paths, query strings, cookies, and `Set-Cookie` headers. Set the backend's `BETTER_AUTH_URL` and the registered Google callback to that same public HTTPS origin, and keep `BETTER_AUTH_ERROR_PATH=/sign-in`. The Vite dev proxy isn't included in the built assets.

Run `node --test` for the client auth and local proxy contract checks (no Google or database access).

## OpenRouter key setup

`/settings/openrouter` uses the existing signed-in cookie session and same-origin `/api/mail-butler/openrouter` routes. The existing Vite proxy forwards these requests without changing Origin or cookies. A separate browser origin is not supported by the backend; `credentials: 'include'` does not fix CORS or origin rejection. Production needs the reverse proxy described above. Use HTTPS outside local development.

Server operator must apply backend database migrations and configure `OPENROUTER_KEY_ENCRYPTION_KEY` with 32 random bytes in standard base64, on the server only. Never expose it in frontend build variables.

User-run live acceptance (do not share your key with an agent):

1. Start the configured backend and frontend under the same public origin as `BETTER_AUTH_URL`; sign in normally and open `/settings/openrouter`.
2. Select **Get an OpenRouter API key**, create/copy a key privately, then paste it into the password input. Select **Save key**. Expect **Key saved**, cleared input, and a fresh status GET with `configured: true`, `model: null`, `endpoint: null`.
3. Reload. Saved status remains, but the secret never appears in status responses, URLs, console output, or browser storage. Replacement follows the same flow and resets prior model/endpoint selection.
4. Select **Remove key**. Expect a fresh status GET with `configured: false`, `model: null`, `endpoint: null`. Reload confirms removal. The provider-side key remains managed separately on OpenRouter.

Key setup does not make chat ready. Model/endpoint selection is separate and not provided here. Automated checks use stubbed HTTP only; they do not validate a real OpenRouter key.
