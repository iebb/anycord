# Anycord

[![CI on master](https://github.com/iebb/anycord/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/iebb/anycord/actions/workflows/ci.yml?query=branch%3Amaster)
[![Release builds](https://github.com/iebb/anycord/actions/workflows/release.yml/badge.svg?event=push)](https://github.com/iebb/anycord/releases/latest)
[![Join the TestFlight beta](docs/badges/testflight.svg)](https://testflight.apple.com/join/SCmqqMDJ)

Anycord is a Discord-style client for your Telegram account. Open a Telegram forum group as a server, switch topics with the channel list, and keep private chats and regular groups together in **Messages**. Your messages, membership, and read state stay on Telegram.

![Anycord desktop with the Fieldwork Studio server rail, the general channel, a shared illustration, and the online member list](docs/screenshots/desktop-channel.webp)

## Get Anycord

| Platform | Install |
| --- | --- |
| iPhone and iPad | [Join the beta on TestFlight](https://testflight.apple.com/join/SCmqqMDJ) |
| macOS | [Join on TestFlight](https://testflight.apple.com/join/SCmqqMDJ) · [Apple silicon ZIP](https://github.com/iebb/anycord/releases/latest/download/Anycord-darwin-arm64.zip) · [Intel ZIP](https://github.com/iebb/anycord/releases/latest/download/Anycord-darwin-x64.zip) |
| Android | [Download the debug APK](https://github.com/iebb/anycord/releases/latest/download/Anycord-Android.apk) |
| Windows | [x64 ZIP](https://github.com/iebb/anycord/releases/latest/download/Anycord-win32-x64.zip) · [ARM64 ZIP](https://github.com/iebb/anycord/releases/latest/download/Anycord-win32-arm64.zip) |
| Linux | [x64 ZIP](https://github.com/iebb/anycord/releases/latest/download/Anycord-linux-x64.zip) · [ARM64 ZIP](https://github.com/iebb/anycord/releases/latest/download/Anycord-linux-arm64.zip) |
| Web | Open your host’s Anycord URL in a browser, or [run your own server](deploy/README.md). |

On an Apple device, open the invitation in TestFlight and tap **Accept**, then **Install**. For desktop ZIPs, extract the archive and launch Anycord. The release page also includes the iOS simulator build and Xcode device archive. [All releases](https://github.com/iebb/anycord/releases)

## Sign in

- **With a QR code**, choose **Use QR code → Show QR code** in Anycord. On a device already signed in to Telegram, open **Settings → Devices → Link Desktop Device** and scan the code.
- **With a phone number**, choose **Log In**, enter your number with its country code, then enter the code Telegram sends. If you use Telegram two-step verification, enter your password when prompted.

The desktop and mobile apps connect directly to Telegram by default. On a phone, **Connection settings** also offers SOCKS5, MTProxy, or a hosted Anycord server. Official builds include Telegram application credentials. To supply your own, choose **Use my own API credentials** at sign-in. [Get an API ID and hash from Telegram](https://my.telegram.org/apps)

## On iPhone

<a href="docs/screenshots/iphone-channels.webp"><img src="docs/screenshots/iphone-channels.webp" width="232" alt="Dark appearance with the server rail and the selected forum’s topic list"></a>
<a href="docs/screenshots/iphone-messages.webp"><img src="docs/screenshots/iphone-messages.webp" width="232" alt="Messages showing Telegram private and group chats, previews, dates, and unread badges"></a>
<a href="docs/screenshots/iphone-keyboard.webp"><img src="docs/screenshots/iphone-keyboard.webp" width="232" alt="A channel in light appearance with the iOS keyboard open below the composer"></a>

The screenshots show sample conversations in the desktop client and iPhone simulator. Tap a phone screenshot to see it at full size.

## Find your way around

| In Anycord | What you can do |
| --- | --- |
| **Servers and channels** | Open a forum’s topics, including General. Create or rename topics, invite members, or moderate the group with your Telegram permissions. On desktop, press `Ctrl+K` or `⌘K` to jump to another channel. |
| **Messages** | Read private chats and groups without topics. To show or hide those groups on the left, open **User Settings → Appearance → Show group chats in the sidebar**. Broadcast-only Telegram channels are deferred. |
| **Chat** | Reply, react, pin, search, or send a poll, voice note, or file up to 20 MiB. On iPhone, open the composer trays for photos, emoji, saved GIFs, and recent stickers. |
| **User Settings** | Update your Telegram profile, choose Light, Dark, Onyx, or Sync with device, and adjust message spacing, previews, and text size. The iPhone keyboard follows your appearance setting. |
| **Voice and video** | Choose **Join voice and video** in a conversation. Your microphone and camera start off by default. Calls use a shared LiveKit server. [Set up calls](deploy/README.md#voice-and-video) |

[Build and test the clients](docs/README.md) · [Run the web server](deploy/README.md) · [Publish Apple builds](app-store/README.md)
