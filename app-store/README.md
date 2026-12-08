# Apple builds and distribution

To install Anycord on iPhone, iPad, or Mac, open the public beta invitation on that device. [Join Anycord on TestFlight](https://testflight.apple.com/join/SCmqqMDJ)

## What a release publishes

Both Apple platforms use Kitta’s Anycord app record and bundle ID `chat.anycord.client`. A version tag such as `v0.4.2` starts two delivery paths.

| Platform | From tag to processed build |
| --- | --- |
| iOS and iPadOS | **Release clients** builds the Xcode device archive and simulator app. After the GitHub release is public, **Kitta App Store** verifies the archives, signs the device build, uploads it, and waits for Apple processing. [Release workflow](../.github/workflows/release.yml) · [iOS delivery workflow](../.github/workflows/app-store.yml) |
| macOS | The **macOS TestFlight** workflow archives a universal, sandboxed Electron Mac App Store build. It checks both CPU architectures, the embedded Telegram defaults, and the version before signing, uploading, and waiting for processing. [Mac delivery workflow](../.github/workflows/mac-testflight.yml) |

The iOS workflow checks the signed executable for iOS SDK 27 or later. Both current Apple packages declare `ITSAppUsesNonExemptEncryption` as `false`. For a completed delivery, check the workflow summary for the platform, marketing version, and build number Apple processed. Apple requires a new build number to replace an accepted binary.

## Configure the Kitta team

In GitHub, open **Settings → Environments → kitta** and configure the following values. Both delivery workflows use this environment.

| Setting | Value |
| --- | --- |
| `ASC_KEY_ID`, `ASC_ISSUER_ID` | App Store Connect API key ID and issuer ID. Store each as a secret. |
| `ASC_PRIVATE_KEY` | Full multiline contents of the matching `.p8` file, stored as a secret. |
| `APPLE_TEAM_ID` | The 10-character Apple Developer team ID. The workflows accept an environment secret or variable. |
| `TESTFLIGHT_INTERNAL_GROUP_ID` | Optional environment variable selecting an internal testing group. Apple handles automatic groups. If the team has a single internal group with manual distribution, the upload workflow adds the build to it. |

The API key needs access to the Anycord record and cloud-managed distribution signing. A maintainer submitting for App Review also needs submission privileges. Official native builds read `TELEGRAM_API_ID` and `TELEGRAM_API_HASH` from repository secrets.

## Retry a delivery

1. Check the platform and build number in the workflow summary. If a delivery is in progress, follow that run. If a signing or export job failed, correct its reported issue and select **Re-run failed jobs** to reuse the successful archive.
2. To deliver an already published iOS archive with the current delivery script, choose **Actions → Kitta App Store → Run workflow**, select `master`, set `tag` to the published tag, and choose `testflight`. The workflow verifies the downloaded archives against the release digests. Choose `upload` only when you need to rebuild that tag with Xcode 27.
3. For macOS, choose **Actions → macOS TestFlight → Run workflow** on `master`. Enter the tag and the original tagged Mac workflow’s numeric run ID in `archive_run_id`. The workflow verifies that the saved archive comes from that tag and commit before export.

The workflows assign processed builds to internal groups. Manage external groups and any required Beta App Review in App Store Connect. Share the public invitation with external testers. [Public beta invitation](https://testflight.apple.com/join/SCmqqMDJ)

## App Review

App Review is a manual iOS action. Run **Kitta App Store** on `master` with the release tag and `operation=check` to verify the archives, capture iPhone and iPad screenshots, and see the listing’s configuration status.

For a new listing, choose **Apps → New App** in the Kitta team. Use platform **iOS**, name **Anycord**, primary language **English (U.S.)**, and bundle ID `chat.anycord.client`. A new listing can use the SKU `anycord-ios`. Complete support and privacy URLs, age rating, content rights, app privacy, encryption, pricing, availability, and the review contact. Provide reviewers a way to sign in to Telegram.

When the listing and build are ready for review, the `submit` operation fills empty English listing fields, attaches store screenshots, and records Apple’s submission ID. New versions use manual release after approval. [English listing copy](en-US.json) · [Apple delivery script](../scripts/app-store.sh)

## Mac downloads on GitHub

The standalone Mac ZIPs come from a separate Developer ID workflow that builds and launches the Intel and Apple silicon apps on their respective hardware. To sign and notarize these builds, configure the repository secrets `MACOS_CERTIFICATE_P12` (base64), `MACOS_CERTIFICATE_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID`. When Developer ID signing is unconfigured, the workflow publishes ad-hoc signed ZIPs. If macOS asks for approval after the first launch attempt, **System Settings → Privacy & Security → Open Anyway** applies to the app you just opened.

[Standalone Mac build workflow](../.github/workflows/macos.yml) · [All downloads](../README.md#get-anycord)
