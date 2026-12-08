# Run an Anycord server

One Node.js process serves the web client, handles Telegram sign-in, and streams chat updates to the browser. Desktop and mobile users can also connect to this server. Choose a host you trust with Telegram account access. [Get the native clients](../README.md#get-anycord)

## Start locally

Use Node.js 24, the version used in CI. From a fresh checkout, run the following commands.

```sh
git clone https://github.com/iebb/anycord.git
cd anycord
cp .env.example .env
ELECTRON_SKIP_BINARY_DOWNLOAD=1 CAPACITOR_NODEJS_SKIP_DOWNLOAD=1 npm ci
npm run build
npm start
```

Open `http://127.0.0.1:3000` and choose **Log In** or **Use QR code**. The two install flags skip downloads used only to build native clients. If the sign-in form asks for an API ID and hash, enter your own pair or configure server defaults. [Get Telegram application credentials](https://my.telegram.org/apps)

From a second terminal, `curl --fail http://127.0.0.1:3000/healthz` should return `{"status":"ok"}`. The server needs outbound TCP access to Telegram data centers on port 443 for sign-in and messaging.

## Serve over HTTPS

Edit the ignored `.env` file in the repository root and restart the process. This example assumes the HTTPS reverse proxy runs on the same machine.

```dotenv
HOST=127.0.0.1
PORT=3000
APP_ORIGIN=https://chat.example.com
TRUST_PROXY=loopback
```

1. Point your domain and TLS reverse proxy at the server. Set `APP_ORIGIN` to the origin people will actually open. If your proxy runs on another machine, adjust the bind address and set `TRUST_PROXY` to the proxy’s address or subnet.
2. Forward the public `Host` and set `X-Forwarded-Proto` to the client-facing protocol. Turn off response buffering for `/api/events` and allow a read timeout longer than its 25-second heartbeat. Allow multipart requests large enough for a 20 MiB attachment plus form data.
3. To offer default sign-in credentials, set both `TELEGRAM_API_ID` and `TELEGRAM_API_HASH` in the environment or `.env`. The server also accepts `APP_ID` and `APP_HASH`. A personal pair entered at sign-in takes precedence and goes to the selected server.
4. Open your public URL and sign in. A mobile user can select **Connection settings → Anycord web server** and enter that same HTTPS origin. The desktop app accepts it through `ANYCORD_SERVER_URL`. [Desktop launch options](../docs/README.md#desktop)

Telegram sessions live in process memory. The browser holds an opaque `HttpOnly`, `SameSite=Strict` cookie marked `Secure` over HTTPS. A restart or the 12-hour expiry requires a new sign-in. Run one instance, or use sticky routing so each user’s requests return to the instance holding their session.

## Voice and video

Messaging uses Telegram. Calls use LiveKit for audio and video. Anycord checks Telegram membership before issuing a room token. Participants in the same call need to reach the same LiveKit project.

For LiveKit Cloud or an existing installation, set all three values on the Anycord server and restart it. `LIVEKIT_URL` is the WebSocket address the **clients** can reach. Keep the signing secret on the server.

```dotenv
LIVEKIT_URL=wss://calls.example.com
LIVEKIT_API_KEY=
LIVEKIT_API_SECRET=
```

To run the included single-node LiveKit configuration on Linux, set the key and secret in `.env` first. From the repository root, start the media service.

```sh
docker compose -f compose.media.yml up -d
```

| Endpoint | Configuration |
| --- | --- |
| Signaling | Terminate TLS for `calls.example.com` at a reverse proxy. Forward WebSocket upgrades to LiveKit on `127.0.0.1:7880`. |
| Media | Allow inbound TCP 7881 and UDP 7882 to the LiveKit host. Ensure clients can reach its advertised public address. |
| Restrictive networks | Configure TURN on your own media server or use a LiveKit Cloud project. |

To check a call, sign in with two Telegram accounts that share a group. Open the same conversation on both clients, select **Join voice and video**, and turn on each microphone or camera. Browsers need HTTPS or a loopback origin for microphone and camera access. The client targets 64 kbps mono Opus, uses device echo cancellation and noise suppression, and adapts camera video from a default of 720p. Users can select 360p or 1080p in **Voice & Video**.

[Compose file](../compose.media.yml) · [LiveKit configuration](livekit.yaml) · [LiveKit deployment guide](https://docs.livekit.io/transport/self-hosting/deployment/) · [Ports and firewall](https://docs.livekit.io/transport/self-hosting/ports-firewall/)
