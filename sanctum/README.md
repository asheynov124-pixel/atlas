# Sanctum

A private photo and video vault for iPhone, with an AI studio built in.

Everything you put in Sanctum is encrypted on the phone with a key only you hold. There is no account,
no server and no sync service. The app never talks to anyone except the AI services you choose to use
in Studio, and your own Mac if you pair it.

## What it does

**Vault**
- **Import from Photos, fast.** Sanctum encrypts several items at once. When a batch is done, it offers
  to delete the originals from Photos, but only after every encrypted copy is safely written.
- **Browse like Photos.** Library, viewer, editor, albums, smart collections, a private camera and
  on-device search ("beach", "dog", "text in photos"). Nothing is uploaded.
- **Clean Up.** Finds duplicates, near-identical bursts, big videos and screenshots, all on the phone.

**Unlock, and getting back in**
- **PIN and Face ID.** Your iPhone passcode can be added as a fallback.
- **Recovery Key.** It's shown once at setup: write it down. If you forget your PIN *and* Face ID
  stops working, it still opens the vault.
- **Wrong PINs lock you out for longer each time.** Changing the clock or restarting the phone doesn't
  reset that.
- **Break-in photos.** After wrong PINs, Sanctum quietly takes a front-camera photo and shows it to you
  next time you unlock.

**Staying hidden**
- **Decoy vault.** A second PIN opens a separate, harmless vault.
- **Panic.** Turn the phone face down or shake it, and Sanctum jumps to the decoy (or simply locks).
- **Disguise.** Change the icon to Calculator, Notes or Compass, and optionally show a working
  calculator instead of the lock screen. Type your PIN and press = to open the vault.
- **Privacy shield.** Sanctum hides itself in the app switcher and during screen recording.

**Studio**
- **Make and edit images, short videos and voice** with Grok Imagine, OpenAI, Gemini and ElevenLabs,
  or free on your own Mac with Draw Things or ComfyUI. Results land in the vault, encrypted.
- **Multiverse.** One prompt goes to up to four makers at once, shown side by side. Keep the best one,
  or fork it into the next round.
- **Bring to life.** Turns a still photo into a short clip.
- **Photos stay private.** Before any photo leaves the phone for a cloud service, Sanctum asks you, and
  strips its location and camera details.

**Your Mac, through Harbor** (optional, see [`Harbor/README.md`](Harbor/README.md))
- **Mac Mirror.** An always-current encrypted copy of the vault on your Mac. Restore from it if you
  lose the phone. The Mac only ever holds encrypted files.
- **Night shift.** Queue photos for Draw Things to restyle overnight on the Mac. The results come back
  sealed to your vault.

**Send to Sanctum**
- **Share straight into the vault.** In any app's share sheet, choose Sanctum. Items are encrypted
  right there and appear next time you unlock.

## Installing it on your iPhone

Sanctum isn't on the App Store. There are two ways to install it. Neither needs Xcode.

### Option A: sideload, free

You need a computer, a free Apple ID and a cable the first time.

1. Open the repository's **Actions** tab, then the latest green **Sanctum iOS** run. Download the
   **Sanctum-ipa-…** artifact (you must be signed in to GitHub) and unzip it to get
   `Sanctum-unsigned.ipa`.
2. Install [AltStore](https://altstore.io) or [Sideloadly](https://sideloadly.io) on your computer and
   sign in with your Apple ID.
3. Drag the `.ipa` in and install it to your phone.
4. On the phone, go to **Settings → General → VPN & Device Management** and trust your Apple ID.
   Then turn on **Developer Mode** when iOS asks (**Settings → Privacy & Security**).

A free Apple ID signs apps for 7 days at a time. AltStore re-signs automatically in the background when
your phone and computer share Wi-Fi. Your vault isn't affected when a signature expires: re-sign, and
everything is still there.

"Send to Sanctum" needs an App Group. AltStore and Sideloadly register it with your Apple ID. Each
install uses 2 of the 10 free App IDs per week.

### Option B: TestFlight ($99/year Apple Developer account)

Use this if you want it to just keep working with no re-signing.

1. Create the app in App Store Connect with a bundle ID you own, for example `com.yourname.sanctum`.
2. Create an App Store Connect API key (Users and Access → Integrations).
3. In this repository's **Settings → Secrets and variables → Actions**, add these secrets:
   `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8_BASE64` (the `.p8` file, base64-encoded) and
   `APPLE_TEAM_ID`. Add a *variable* `SANCTUM_BUNDLE_ID` with your bundle ID.
4. Run **Actions → Sanctum TestFlight → Run workflow**. It builds, signs and uploads. Install from the
   TestFlight app.

Keys go into GitHub's encrypted secrets, never into the code.

### Option C: the web version (no install, no Apple account)

`sanctum/web` is a home-screen web app with the same idea: everything is encrypted
on the phone (AES-256, PIN + Recovery Key, optional Face ID passkey) and nothing is uploaded.

1. Open the Sanctum web address in Safari.
2. Share → **Add to Home Screen**, then open Sanctum from the Home Screen and set it up there.
   (The Home Screen app has its own storage, which iOS does not clean up automatically.)
3. Create a PIN and save the Recovery Key.

What it can't do compared with the native app: delete originals from Photos for you
(it opens Photos and shows the steps instead), the share extension, Harbor and Draw Things.
Deleting the Home Screen app erases its vault, so use **Settings → Back up vault**.
A backup opens only with your Recovery Key, never the PIN, so a 6-digit PIN can't be guessed from a copied file.

## First run

1. **Begin**, then choose a PIN (4 or more digits; 6 is a good balance).
2. **Write down the Recovery Key.** Sanctum makes you confirm part of it before going on. Keep it
   somewhere that isn't this phone: on paper, or in your password manager.
3. Turn on Face ID if you like. Optionally allow the iPhone passcode as a fallback.
4. **Import.** Pick photos, then let Sanctum delete the originals, or not, as you choose.

## Studio setup

Open **Studio → ⚙︎ (settings)** and paste a key for each service you want. Keys are stored in the iPhone
Keychain, device-only, and are sent only to that service.

| Service | What you need |
|---|---|
| Grok Imagine | An xAI API key |
| OpenAI | An OpenAI API key |
| Gemini | A Google AI Studio key. Image generation needs a paid tier; the free tier allows none. |
| ElevenLabs | An ElevenLabs key with credits (voice, sound, music) |
| Draw Things (free) | Draw Things on your Mac: **Settings → Advanced → API Server** ON, HTTP, port 7860, and **Bridge Mode OFF**, so nothing leaves the Mac. In Sanctum, enter the Mac's Tailscale address. |
| ComfyUI (free) | ComfyUI running on your Mac, reachable over Tailscale |

## How your data is protected (short version)

- **How files are locked.** Each file is encrypted with AES-256-GCM, in 1 MB chunks, with its own key.
  That key is derived from a master key that never leaves the phone.
- **Getting to the master key.** Your PIN, Face ID, the iPhone passcode and the Recovery Key are four
  separate ways to unlock it.
  - Your PIN is stretched with PBKDF2 and mixed with a secret kept in the Keychain. A copied
    phone backup alone can't be brute-forced.
- **Hidden in the background.** When the app goes to the background, the screen is covered and
  decrypted copies are wiped. After the auto-lock delay, or as soon as iOS would suspend the app, the
  key is dropped from memory.
- **Audited.** The code went through two rounds of security review (41 findings) plus automated
  reviews. The details, and the honest limits, are in [`docs/SECURITY.md`](docs/SECURITY.md).

**What Sanctum can't protect against:** someone who knows your PIN, a compromised or jailbroken
iPhone, or losing both the phone and your Recovery Key. If you lose the Recovery Key and forget your
PIN, the vault can't be opened by anyone, including you. That's the point, so keep the key safe.

## For developers

- **Build:** `./scripts/generate.sh` generates the Xcode project from `project.yml` (needs
  XcodeGen). CI does this on every push.
- **Code:** see [`ARCHITECTURE.md`](ARCHITECTURE.md) and the `*Contracts.swift` files.
- **CI:** builds, runs the unit tests and the screenshot tour in the Simulator, and builds Harbor and
  the `.ipa`. Results and screenshots are published to the `sanctum-ci` branch.
