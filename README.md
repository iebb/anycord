# Anycord

Anycord is a web, desktop, and mobile client for Telegram communities. A Telegram forum group appears as a server, and each topic appears as a text channel. Messages and membership use the signed-in user's Telegram account. The interface uses an original design with familiar server, channel, and member navigation.

## Run the web server

Use Node.js 22 or later.

```sh
npm ci
cp .env.example .env
npm run build
npm start
```

Open `http://127.0.0.1:3000` on the machine running the server. To set a default for sign-in, configure `TELEGRAM_API_ID` and `TELEGRAM_API_HASH` in the server environment or its ignored `.env` file. The server also accepts `APP_ID` and `APP_HASH`. It needs outbound MTProto access to Telegram data centers on TCP port 443.

For multiple users, run this server behind an HTTPS reverse proxy, set `APP_ORIGIN` to its public HTTPS origin, and set `TRUST_PROXY` to the address or subnet of the trusted proxy. Preserve the public host and forwarded protocol. Disable buffering for `/api/events` and allow a read timeout longer than the 25-second heartbeat. The backend holds Telegram user sessions in memory and uses opaque, HttpOnly cookies. Users sign in again after a server restart or a 12-hour session expiry. Use one server instance or route a user's requests to the instance that holds their session. Host Anycord on infrastructure that users trust with access to their Telegram account.

Use **Sign in** and choose QR or phone. To supply application credentials for your own sign-in, select **Use my own API credentials** and enter your API ID and hash. If the server has no default, the form shows those fields automatically. Personal application credentials are sent to the server for that sign-in and take precedence over its default. Get a pair from [Telegram’s developer portal](https://my.telegram.org/apps).

QR sign-in uses **Settings → Devices → Link Desktop Device** in an existing Telegram app. Anycord prompts for the Telegram two-step password when the account requires it. Telegram may require login methods unavailable to third-party phone flows. Use QR in that case.

## Desktop

Run `npm run desktop` to open the Electron app from source. By default the app starts an embedded web server on loopback. To use a shared server, set `ANYCORD_SERVER_URL` to its HTTPS origin before launching. The packaged app accepts this environment variable too. The embedded server accepts personal credentials through the sign-in form and can use application credentials from its environment as a default.

Build for the current platform with `npm run desktop:package`. Pass a platform and architecture for a cross-build, for example `npm run desktop:package -- --platform=win32 --arch=x64`. The output is under `release/`. Sign builds on the target platform before distribution.

## Mobile

On iOS or Android, open your live HTTPS server in the browser and install it from the browser menu or with **Add to Home Screen**. The installable web client uses the same features as desktop.

The repo also includes Capacitor projects for native distribution. Build them against your chosen server origin. Omitting the environment variable builds a bundled demo.

```sh
ANYCORD_SERVER_URL=https://chat.example.com npm run mobile:sync
npx cap open android
npx cap open ios
```

Android requires the Android SDK and JDK 21. For a debug APK, run `./gradlew assembleDebug` from `android/`. For iOS, open and sign the app in Xcode on a Mac. The native apps load the selected server in a WebView. Use a reachable HTTPS deployment for live login and sync.

The **iOS simulator** workflow builds and launches the app on a macOS runner. Its artifact contains the simulator app and a launch screenshot. Run it manually with an HTTPS server origin to build a client for that deployment, or leave the origin blank for the bundled demo. A physical iPhone build still requires Apple signing.

## Discord workflow mapping

| Workflow | Telegram model and coverage |
| --- | --- |
| Servers, server creation, invites | Forum groups. Create, join, or leave a forum group and invite members where Telegram permissions allow. |
| Text channels, read state, channel management | Forum topics, including the General topic. Unreads and temporary or indefinite channel mutes sync to Telegram. Create, rename, close, and delete use Telegram permissions. |
| Message history and text chat | Topic history and Telegram messages, with send, edit, delete, channel references, and direct message replies inside a channel. |
| Reactions, attachments, pins, links | Telegram reactions, files, pinned messages, and message permalinks. In-client attachment transfers are capped at 20 MB. Telegram controls available reactions and editing rights. |
| Message search, member list, Quick Switcher | Channel-scoped Telegram search and searchable, paginated member lists. Ctrl+K or Command+K switches servers or channels in the current server. |
| Channel categories and overrides | Telegram forum topics are flat. Category nesting and Discord's per-channel role overrides are outside the current client. |
| Roles, moderation, and audit logs | Telegram owners and admins govern member timeouts, kicks, bans, and unbans. The Audit Log displays recent Telegram server activity. Custom Discord-style roles are outside the current client. |
| Voice channels, video, screen sharing, and stages | Telegram group calls are group-scoped. In-app calls and streaming are outside the current client. |
| Nested threads and forum posts | A Telegram topic already uses a thread root. Anycord supports replies inside each channel. Nested Discord-style threads are outside the current client. |
| DMs, ordinary group chats, announcement broadcasts | Deferred. Anycord lists Telegram forum groups. |
| Friends, account switching, notifications, emojis and stickers | Member presence and common emoji reactions are available. Friends lists, multiple active accounts, push notifications, and custom server emoji and sticker management are outside the current client. |
| Bots, slash commands, webhooks, integrations, and subscriptions | Telegram bots can participate at the protocol level. Discord application integrations, Nitro, boosts, and server subscriptions are outside the current client. |

The chat and membership data come from Telegram. Demo data are stored in the client and demo attachments last for the current page session.

## Checks

`npm test` checks topic isolation, moderation permissions, and QR and phone login session handling with a simulated Telegram client. `npm run build` checks the production frontend. The demo supports messaging, channel management, member moderation, and mobile navigation without a Telegram account.

GitHub Actions runs tests and builds the frontend. To enable the live Telegram check on `main`, add `TELEGRAM_API_HASH` as an Actions repository secret. The workflow uses API ID `REDACTED_TELEGRAM_APP_ID` unless the `TELEGRAM_API_ID` Actions variable supplies a different ID. The check requests a QR token from Telegram and ends the sign-in attempt without scanning it. Run the same check locally with `npm run check:telegram`.

### References

[Telegram forums](https://core.telegram.org/api/forum), [Telegram QR sign-in](https://core.telegram.org/api/qr-login), [Fluxer](https://github.com/fluxerapp/fluxer).
