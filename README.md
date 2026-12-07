# Anycord

Anycord is a web, desktop, and mobile client for Telegram communities. A Telegram forum group appears as a server, and each topic appears as a text channel. Messages and membership use the signed-in user's Telegram account. Telegram private chats and groups without topics open from **Messages** in the left sidebar. The interface uses Discord-style window controls, channel navigation, and a member list.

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

Choose **Log In** for a phone code or **Use QR code** to sign in from Telegram on another device. To supply application credentials for your own sign-in, select **Use my own API credentials** and enter your API ID and hash. If the server has no default, the form shows those fields automatically. Personal application credentials are sent to the server for that sign-in and take precedence over its default. Get a pair from [Telegram’s developer portal](https://my.telegram.org/apps).

QR sign-in uses **Settings → Devices → Link Desktop Device** in an existing Telegram app. Anycord prompts for the Telegram two-step password when the account requires it. Telegram may require login methods unavailable to third-party phone flows. Use QR in that case.

## Desktop

Run `npm run desktop` to open the Electron app from source. By default the app runs its own loopback server and connects directly to Telegram from your computer. Official GitHub desktop and mobile builds include Telegram application defaults. Open **Use my own API credentials** on the sign-in form to override them. To use a shared Anycord server, set `ANYCORD_SERVER_URL` to its HTTPS origin before launching. Use `--direct` on the packaged executable, or `npm run desktop -- --direct` from source, to select the embedded server even when a shared server is configured.

Direct mode can join calls when its embedded server has credentials for the same LiveKit project as the other participants. Hosted mode uses the shared server's LiveKit configuration.

Build for the current platform with `npm run desktop:package`. Build macOS targets on a Mac so the final app and its nested frameworks are signed together. Pass a platform and architecture for a cross-build, for example `npm run desktop:package -- --platform=win32 --arch=x64`. The output is under `release/`. The release workflow verifies the extracted ZIP and opens the app on both Intel and Apple silicon. For Developer ID signing and Apple notarization, set the repository secrets `MACOS_CERTIFICATE_P12` (base64), `MACOS_CERTIFICATE_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID`. Without these, the Mac workflow produces an ad-hoc signed build. After attempting to open it, approve it in **System Settings → Privacy & Security → Open Anyway** if prompted.

## Mobile

The native Android and iOS apps connect directly to Telegram by default. Each app runs its own backend bound to the device loopback interface. On first launch, sign in with your phone number or Telegram QR. You can enter personal Telegram application credentials in the sign-in screen.

Open **Connection settings** on the sign-in screen or in **User settings**. Choose **Direct to Telegram**, **SOCKS5 proxy** (optional username and password), **MTProxy** (address, port, and secret), or **Anycord web server** (HTTPS origin). In proxy mode the device keeps the Telegram session and sends MTProto through the proxy. In hosted mode the selected Anycord server handles sign-in, messaging, and LiveKit calls. Connection settings are saved in the app’s private storage. Changing the connection starts a new sign-in session. Direct sessions live in the embedded backend’s memory.

```sh
npm ci
npm run mobile:sync
npx cap open android
npx cap open ios
```

The native build accepts `TELEGRAM_API_ID` and `TELEGRAM_API_HASH` from the environment or ignored `.env` as its sign-in defaults. These defaults can be recovered from a distributed client. Set `ANYCORD_SERVER_URL` when building to preselect your own hosted server on first launch. Users can change it on the device.

The release includes an Android debug APK, an Apple silicon iOS simulator app, and a physical iPhone Xcode archive. Unzip the device archive and open it in Xcode Organizer to sign and distribute it with your Apple team. Android builds use JDK 21, the Android SDK, NDK 27.0.12077973 and CMake 3.22.1. Run `./gradlew assembleDebug` in `android/` after syncing. To build the iPhone client from source, open the project in Xcode and select your signing team. You can also install the web client from a hosted HTTPS server using your mobile browser.

### App Store Connect

The **macOS TestFlight** workflow builds the desktop client with Electron’s Mac App Store distribution. A release tag sends a universal Apple silicon and Intel build to the same Kitta app record as iOS. It verifies the app sandbox, embedded Telegram defaults, and build number, then waits for Apple to process the build. If distribution signing is interrupted, rerun the failed job to reuse its archive. To use an updated export script, run the workflow on `master` with the release tag and the original tagged workflow’s run ID in `archive_run_id`.

The **Kitta App Store** GitHub Actions workflow distributes the physical iOS app from a published Anycord release. Each release automatically sends its verified iOS archive to Kitta’s TestFlight and waits for Apple to finish processing it. The signed build declares `ITSAppUsesNonExemptEncryption` as false. Apple assigns automatic internal groups. If Kitta has a single manual internal group, the workflow adds the build to it. Set the optional `TESTFLIGHT_INTERNAL_GROUP_ID` Actions variable to select a specific internal group. To retry delivery after changing signing permissions, run **Kitta App Store** on `master` with the release tag and `operation=testflight`. It verifies and reuses the published archive. App Review uses a separate manual submission. The `check` operation validates the archives and captures store screenshots of the app running on iPhone and iPad simulators. Its summary reports which Apple credentials or app record are still needed.

Use `upload` to rebuild a release tag on the `xcode-27` runner and deliver the binary to App Store Connect. The workflow verifies that the signed executable was built with iOS SDK 27 or later and waits for Apple to process it. Apple accepts each version and build number once. Use a new build number when replacing an accepted binary.

In the **kitta** GitHub environment, set `ASC_KEY_ID`, `ASC_ISSUER_ID`, and `ASC_PRIVATE_KEY` (the multiline contents of the team's App Store Connect `.p8` key) as secrets. Set `APPLE_TEAM_ID` to the 10-character Apple Developer team ID. The key needs access to Anycord, App Review submission, and cloud-managed distribution signing.

For a new listing in Kitta's App Store Connect team, choose **Apps → New App**, platform **iOS**, name **Anycord**, primary language **English (U.S.)**, and bundle ID `chat.anycord.client`. A new listing can use the SKU `anycord-ios`. Set the publisher's support and privacy URLs, App Review contact, availability and pricing, and complete Apple's age rating, privacy, content rights, and encryption questions. Reviewers need access to a Telegram account for signed-in features.

Run the workflow on `master` with the release tag and `operation=submit`. It fills empty English listing fields, adds the store screenshots, waits for Apple to process the build, and submits it for review. The run summary records Apple's submission ID. New App Store versions use manual release after approval.

## Voice and video

Each Telegram topic can host an Anycord group call. Open the topic and use **Join voice and video**. The microphone and camera start off. You can close the call panel and keep the call open while reading another channel. Anycord checks Telegram membership when issuing a call token and uses a LiveKit WebRTC server for the media.

Set these values in the Anycord server's environment or its ignored `.env` file.

```dotenv
LIVEKIT_URL=wss://calls.example.com
LIVEKIT_API_KEY=
LIVEKIT_API_SECRET=
```

Use the values from a LiveKit Cloud project or a self-hosted LiveKit server. For a single-node Linux deployment, set a strong key and secret, expose WebRTC TCP port 7881 and UDP port 7882, and proxy the signaling origin to `127.0.0.1:7880` with TLS and WebSocket support. Then run:

```sh
docker compose -f compose.media.yml up -d
```

For networks that block direct media, use LiveKit Cloud or configure TURN on your self-hosted media server. Browser microphone and camera access requires HTTPS or a loopback address. [LiveKit deployment guide](https://docs.livekit.io/transport/self-hosting/deployment/) · [LiveKit ports and firewall](https://docs.livekit.io/transport/self-hosting/ports-firewall/)

Discord uses WebRTC and server-side forwarding for group calls, and offers Krisp noise suppression. Anycord uses Opus with a 64 kbps mono target, discontinuous transmission, redundant audio packets where supported, and device echo cancellation, noise suppression, and automatic gain control. Camera video defaults to 720p and adjusts to the connection and active tiles. Voice & Video settings also offer 360p and 1080p. WebRTC encrypts media between clients and LiveKit. [Discord voice architecture](https://discord.com/blog/how-discord-handles-two-and-half-million-concurrent-voice-users-using-webrtc) · [Discord Krisp FAQ](https://support.discord.com/hc/en-us/articles/360040843952-Krisp-FAQ)

## User settings

Open the gear beside your account. **My Account** and **Profiles** let you update your Telegram username, name, bio, and avatar.

**Appearance** controls the theme, chat density, font size, message spacing, and group chat sidebar. Choose **Sync with device** to follow your operating system. **Text & Images** controls inline media, link previews, reactions, and the clock format. **Accessibility** controls motion and link underlines. **Voice & Video** sets devices, camera resolution, audio processing, and microphone and deafen defaults for the next call. These preferences are saved on the current device or browser.

## Discord workflow mapping

| Workflow | Telegram model and coverage |
| --- | --- |
| Servers, server creation, invites | Forum groups. Create, join, or leave a forum group and invite members where Telegram permissions allow. |
| Text channels, read state, channel management | Forum topics, including the General topic. Unreads and temporary or indefinite channel mutes sync to Telegram. Create, rename, close, and delete use Telegram permissions. |
| Message history and text chat | Topic history and Telegram messages, with send, edit, delete, channel references, and direct message replies inside a channel. |
| Reactions, attachments, pins, links | Telegram reactions, files, pinned messages, and message permalinks. In-client attachment transfers are capped at 20 MB. Telegram controls available reactions and editing rights. |
| Message search, member list, Quick Switcher | Search across a server or limit results to one channel. Open Members for the searchable directory. Ctrl+K or Command+K switches servers or channels. The title bar provides back and forward navigation. |
| Channel categories and overrides | Telegram forum topics are flat. Category nesting and Discord's per-channel role overrides are outside the current client. |
| Roles, moderation, and audit logs | Telegram owners and admins govern member timeouts, kicks, bans, and unbans. The Audit Log displays recent Telegram server activity. Custom Discord-style roles are outside the current client. |
| Voice channels and video | Anycord calls are attached to Telegram topics and group chats. A separate LiveKit server forwards the media. Screen sharing and stages remain open. |
| Nested threads and forum posts | A Telegram topic already uses a thread root. Anycord supports replies inside each channel. Nested Discord-style threads are outside the current client. |
| Messages and contacts | Telegram private chats, basic groups, and supergroups without topics share a conversation list with previews, dates, and unread counts. On phones, use **New message** to open a username or **Add Friends** to add a Telegram contact. |
| Voice messages and gifts | Record and preview a voice note before sending it to Telegram. The gift button opens Telegram’s Premium gifting flow. |
| Announcement broadcasts | Deferred. |
| Friends, account switching, notifications, emojis and stickers | Member presence, emoji reactions, saved Telegram GIFs, and recent Telegram stickers are available. Friends lists, multiple active accounts, push notifications, and custom server emoji and sticker management are outside the current client. |
| Bots, slash commands, webhooks, integrations, and subscriptions | Telegram bots can participate at the protocol level. The Server Boosts panel shows Telegram’s boost count and level. Discord application integrations, Nitro, and paid subscriptions are outside the current client. |

The chat and membership data come from Telegram.

The interface uses a locally installed gg sans font when available and bundles the open-source Source Sans 3 fallback.

## Checks

`npm test` checks topic isolation, moderation permissions, and QR and phone login session handling with a simulated Telegram client. `npm run build` checks the production frontend. The workspace browser check exercises phone login, account settings, messaging and mobile navigation against test-only API responses.

GitHub Actions runs tests and builds the frontend. Set the Actions repository secrets `TELEGRAM_API_ID` and `TELEGRAM_API_HASH` (aliases `APP_ID` and `APP_HASH`). Official native builds validate and bundle the pair in the embedded backend. Anyone with a native package can extract its application defaults. Web deployments read the pair from the server environment. Pull requests can build and test with personal credentials or fixtures. The check requests a QR token from Telegram and ends the sign-in attempt without scanning it. Run the same check locally with `npm run check:telegram`.

The call smoke test uses two Chromium clients and a local development LiveKit server, with simulated Telegram accounts. See the CI workflow for the server command. Run the local check with `npm run check:calls` after building and starting the development media server.

### References

[Telegram forums](https://core.telegram.org/api/forum), [Telegram QR sign-in](https://core.telegram.org/api/qr-login), [Fluxer](https://github.com/fluxerapp/fluxer).
