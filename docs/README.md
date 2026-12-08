# Build and test Anycord

[![CI on master](https://github.com/iebb/anycord/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/iebb/anycord/actions/workflows/ci.yml?query=branch%3Amaster)
[![iOS simulator checks](https://github.com/iebb/anycord/actions/workflows/ios.yml/badge.svg?branch=master)](https://github.com/iebb/anycord/actions/workflows/ios.yml?query=branch%3Amaster)

Anycord shares a React interface and a Node.js Telegram backend across platforms. Electron starts that backend on desktop. Capacitor and Node.js Mobile run it on the phone. The web deployment runs it on the host serving the frontend. [Download a prebuilt client](../README.md#get-anycord)

## Development setup

Use Node.js 24 and npm. Run these commands from the repository root after cloning `https://github.com/iebb/anycord.git`.

```sh
npm ci
npm run dev
```

Open `http://127.0.0.1:3000`. The development server watches the backend and serves the frontend through Vite. To set default Telegram credentials, copy `.env.example` to `.env` and fill in `TELEGRAM_API_ID` and `TELEGRAM_API_HASH`. You can also enter your own pair at sign-in. If Telegram requests a phone login method the client cannot complete, choose **Use QR code** and scan from an existing Telegram session. [Telegram developer portal](https://my.telegram.org/apps) · [Production web setup](../deploy/README.md)

## Desktop

```sh
npm run desktop
```

The app starts an embedded server bound to `127.0.0.1` on an available port. To use a hosted server instead, set `ANYCORD_SERVER_URL=https://chat.example.com` in the launch environment. `npm run desktop -- --direct` overrides that setting for one launch. The packaged executable accepts `--direct` too. Calls in direct mode require the embedded server to use the same LiveKit project as the other participants. [Call configuration](../deploy/README.md#voice-and-video)

`npm run desktop:package` writes the current platform’s app to `release/`. Pass a platform and architecture for a different target, as in `npm run desktop:package -- --platform=win32 --arch=x64`. Build macOS targets on a Mac so the app and its nested frameworks are signed together. GitHub release builds extract and launch the finished ZIP on both Apple silicon and Intel hardware. [macOS signing and distribution](../app-store/README.md#mac-downloads-on-github)

## Android and iOS

The mobile app starts in **Direct to Telegram** mode. **Connection settings** offers SOCKS5 with an optional username and password, MTProxy with a host, port, and secret, or an Anycord HTTPS server. Proxy modes keep the Telegram session on the device. Selecting a new connection starts a new sign-in. Set `ANYCORD_SERVER_URL` at build time to preselect a hosted server for first launch. Users can change it on the device.

Build the mobile web assets and embedded backend once before syncing your target. Repeat the build and sync after changing the shared client.

```sh
npm run mobile:build
```

| Target | Toolchain | From the repository root |
| --- | --- | --- |
| Android | JDK 21, Android SDK 36, NDK 27.0.12077973, CMake 3.22.1 | Run `npx cap sync android`, then `npx cap open android` for Android Studio. To build the APK in a terminal, run `./gradlew assembleDebug` from `android/`. |
| iPhone and iPad | macOS with Xcode. Store archives require Xcode 27 with iOS SDK 27 or later. | Run `npx cap sync ios`, then `npx cap open ios`. Select the App scheme, your device or simulator, and a signing team for a physical device. |

`npm run mobile:sync` builds and syncs both platforms on a machine with both toolchains. GitHub publishes a debug APK, a simulator app for Apple silicon Macs, and an iOS device `.xcarchive`. To sign a device archive for your team, unzip it and open it in Xcode Organizer. To install the beta on an iPhone, iPad, or Mac, use the public invitation. [Join TestFlight](https://testflight.apple.com/join/SCmqqMDJ)

<details>
<summary>First launch on iPhone</summary>

The control below **Log In** and **Use QR code** shows the active connection. Tap **Direct to Telegram** there to configure a proxy or switch to a hosted server before signing in.

<a href="screenshots/iphone-welcome.webp"><img src="screenshots/iphone-welcome.webp" width="232" alt="iPhone welcome screen with phone and QR sign-in options and Direct to Telegram selected"></a>

</details>

## Check a change

```sh
npm test
npm run build
npx playwright install chromium
node scripts/check-workspace.mjs
```

The unit tests cover Telegram topic isolation, permissions, and both login flows. The workspace check opens the production UI and exercises sign-in, conversations, settings, and phone navigation using sample accounts. It runs its own server. The simulator also checks native controls and can capture iPhone screens using sample conversations. [Browser checks](../scripts/check-workspace.mjs) · [iOS checks](../.github/workflows/ios.yml)

| Additional check | What it exercises |
| --- | --- |
| `npm run check:telegram` | Uses the configured API pair to request a live QR token from Telegram, then cancels the attempt. |
| `npm run check:mobile` | Starts the built mobile backend and checks sign-in and connection settings. Run `npm run mobile:build` first. |
| `npm run check:calls` | Connects two Chromium clients to a local LiveKit server and checks audio and video. Use the LiveKit version, ports, and launch command in the [CI workflow](../.github/workflows/ci.yml). |

Official native builds read `TELEGRAM_API_ID` and `TELEGRAM_API_HASH` from GitHub repository secrets. Pull requests can run the fixture-based checks without those secrets. Bundled application defaults are recoverable from a distributed client. Keep personal API credentials in the ignored `.env` file or your environment.

## Telegram behavior

| Area | How it works in Anycord |
| --- | --- |
| Servers and channels | A forum group supplies membership and a flat list of topics. Creating, renaming, closing, deleting, marking read, and muting a topic use Telegram operations. Replies stay inside their topic. |
| Members and moderation | Telegram owner and admin permissions control invites, timeouts, kicks, bans, and unbans. The Audit Log reads recent Telegram activity. Telegram boosts supply the level and count in Server Boosts. |
| Conversations | Private chats and groups without topics appear in Messages. On a phone, **New message** opens a username and **Add Friends** adds a Telegram contact. The gift action opens Telegram’s Premium gifting flow. |
| Messages and media | Telegram supplies message links, pins, reactions, saved GIFs, recent stickers, files, and voice notes. The in-client file limit is 20 MiB. Telegram bots can participate in their chats. |
| Presentation | Appearance and accessibility preferences live on the current device or browser. The interface uses gg sans when installed and includes the open-source Source Sans 3 fallback. |

The current client leaves out broadcast-only Telegram channels, nested channel categories and threads, custom Discord roles and per-channel role overrides, screen sharing, stages, push notifications, and multiple active accounts.

[Telegram forum API](https://core.telegram.org/api/forum) · [Telegram QR sign-in](https://core.telegram.org/api/qr-login) · [Discord voice architecture](https://discord.com/blog/how-discord-handles-two-and-half-million-concurrent-voice-users-using-webrtc) · [Fluxer](https://github.com/fluxerapp/fluxer)
