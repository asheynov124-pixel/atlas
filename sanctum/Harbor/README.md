# Harbor

Harbor is Sanctum's companion for your Mac. It's a small command-line program that runs in the
background and does two jobs for the Sanctum app on your iPhone:

1. **Mac Mirror.** It keeps an exact copy of your vault on the Mac, so a lost or broken phone isn't
   the end of your library. The phone can restore from it. What the phone deletes or replaces stays on
   the Mac for a while longer: see [Getting something back](#getting-something-back).
2. **Night shift.** It restyles photos overnight with [Draw Things](https://drawthings.ai) running on
   the same Mac, and hands the results back to the phone in sealed form.

The phone talks to Harbor over [Tailscale](https://tailscale.com), so it works at home, at work or
on cellular. The wire format is in [`docs/HARBOR_PROTOCOL.md`](../docs/HARBOR_PROTOCOL.md).

## What Harbor can and can't see

- **The mirror is ciphertext only.** The phone encrypts everything before it leaves the device.
  Harbor stores those bytes and checks their SHA-256, and that's all it can do: it never holds a
  vault key, so it can't open anything it stores.
- **Night-shift photos never touch the disk.** The previews the phone sends for a restyle job live
  only in Harbor's memory, and only until the job ends. Each result is sealed (the "SNX1" format) to
  your vault's inbox public key before it's written, and the plaintext is dropped right away.
  Only your unlocked vault can open the results. If Harbor quits mid-job, the remaining inputs are
  simply gone.
- **The connection.** Harbor listens only on the Mac's Tailscale addresses and answers only devices
  on your tailnet, and Tailscale's WireGuard tunnel encrypts the traffic end to end; that's why plain
  HTTP is fine here. On top of that, every request is signed with the pairing token (HMAC-SHA256 over
  the method, path, time and body hash). The token itself never travels, a captured request can't be
  replayed or changed, and a clock more than two minutes off is refused. Harbor slows down an address
  that keeps failing (after 20 failures in 10 minutes, 10 seconds per refusal). A correctly signed
  request is always answered at once, and ends the slowdown.
- **Night-shift photos carry no metadata.** The phone re-encodes each preview from its pixels, so
  location (GPS), camera and date metadata never reach the Mac.
- **The log** (`~/Library/Logs/Harbor/harbor.log`) records method, path template, status and
  duration. It never records tokens, file names, ids, prompts or bodies.

Everything Harbor keeps lives in `~/Library/Application Support/Harbor/` (folders are mode 0700,
`config.json` with the token is 0600):

```
config.json          token, port, Draw Things address, name
harbor.lock          held by the running copy, so a second one can't disturb it
vaults/<vault>/…     the mirror (ciphertext)
vaults/<vault>/Recently Deleted/<day>/…
                     photos the phone deleted or replaced, for 30 days (ciphertext)
vaults/<vault>/Earlier Versions/
                     earlier keys.json and index.snc (ciphertext)
inbox/<vault>/*.snx  sealed night-shift results waiting for the phone
state/<vault>/       manifest.json: cached SHA-256 per file, keyed on size and modification time
tmp/                 uploads in progress (cleared when Harbor starts)
bin/harbor           the copy of Harbor that the LaunchAgent runs
```

## Install

You need macOS 14 or later and Swift. The Xcode Command Line Tools are enough; you don't need Xcode
(`xcode-select --install` if `swift --version` doesn't work).

```sh
git clone https://github.com/asheynov124-pixel/atlas.git && cd atlas/sanctum/Harbor   # or download the repo
swift build -c release
.build/release/harbor install
.build/release/harbor pair
```

`install` copies Harbor to `~/Library/Application Support/Harbor/bin/harbor`, writes
`~/Library/LaunchAgents/app.sanctum.harbor.plist` (RunAtLoad, KeepAlive, running `harbor serve --wait`)
and starts it. From then on it starts whenever you log in, and waits for Tailscale if it isn't
connected yet. It runs from that copy because macOS doesn't let a LaunchAgent run
programs from Desktop, Documents or Downloads. Pass `--in-place` to run it from where it is instead.
After you rebuild, run `harbor install` again to update the copy.

`pair` prints a QR code. On the phone, open **Sanctum → Settings → Mac Mirror → Pair** and scan it,
or paste the `sanctum-harbor://pair?…` line printed underneath. Running `pair` again makes a new
token, which unpairs the old phone; `harbor pair --show` prints the current one again. The running
server picks up a new token by itself.

The first time Harbor starts, macOS may ask whether it may accept incoming network connections.
Click **Allow**.

### Commands

| Command | What it does |
|---|---|
| `harbor serve [--wait] [--allow-lan]` | Runs in the foreground (the LaunchAgent runs `serve --wait`). Ctrl-C stops it cleanly. Listens on the Tailscale addresses only and won't start without Tailscale; `--wait` waits for it instead. `--allow-lan`: see below. |
| `harbor pair [--name NAME] [--host HOST] [--show] [--plain] [--allow-lan]` | New token + QR code with the Mac's Tailscale address. `--host` overrides it with another Tailscale address or a MagicDNS name (`…ts.net`). `--plain` drops the colours (for a dark terminal theme or a file). |
| `harbor status` | Pairing, addresses, Draw Things, LaunchAgent, whether the server answers, storage counts. |
| `harbor config [--drawthings URL] [--port N] [--name NAME]` | Changes settings; with no options it prints them. A new port restarts the agent and needs a new pairing. |
| `harbor install [--in-place] [--allow-lan]` / `harbor uninstall` | Start at login, or stop that. `uninstall` keeps your data. |

Set `HARBOR_HOME` to keep the data somewhere else (an external disk, say); `install` passes it on to
the LaunchAgent.

## Getting something back

The mirror follows the phone, but Harbor never throws a file away at once:

- **`Recently Deleted/<day>/`** holds every photo file the phone deleted or replaced that day, under its
  usual path (`blobs/ab/….snc`). Harbor removes a day's folder for good after 30 days. A second folder for
  the same day is called `<day> 2`, and so on.
- **`Earlier Versions/`** holds up to 35 earlier copies each of `keys.json` (what your Recovery Key opens)
  and `index.snc` (the list of photos and albums): the newest 5, plus the first one replaced on each of
  the last 30 days that had any. The date and time in the name say when that copy was replaced.

Both folders sit inside `vaults/<vault>/`. The days and times are in UTC. The phone can't see or change
them, and they aren't part of a restore. The files are encrypted like the rest of the mirror, so you need
the Recovery Key that belonged to the vault at that time.

To go back, build a second copy of the vault and restore the phone from that. The first copy stays as it
is. In Terminal:

```sh
cd ~/Library/"Application Support"/Harbor/vaults
ls -lt                                      # one folder per mirrored vault
OLD=3f2504e0-4f89-41d3-9a0c-0305e82c3301    # the folder you want something back from
NEW=$(uuidgen | tr A-Z a-z)
cp -cRp "$OLD" "$NEW" && cd "$NEW"          # -c: takes no extra space on the Mac's own disk
ls "Earlier Versions" "Recently Deleted"    # find the last moment when all was well
```

Now, inside the new folder, put back the first copy of each file that was replaced *after* that moment
(use the names `ls` printed), then the deleted photos. If `Earlier Versions` has no copy from after that
moment, the file didn't change: leave it.

```sh
cp -p "Earlier Versions/2026-12-25 04-38-01.250 UTC keys.json" keys.json
cp -p "Earlier Versions/2026-12-25 04-38-01.190 UTC index.snc" index.snc
for day in "Recently Deleted"/*; do cp -Rpn "$day"/. .; done
```

`-n` leaves photos that are still in the mirror alone. If one of those is damaged, copy its earlier file
over it by hand. Then, on an iPhone without a vault, choose **Restore from your Mac**, pick the new copy
and use the Recovery Key. If the phone already has a vault you want to keep, make a backup of it first
(Settings), because restoring needs an empty Sanctum. From then on the phone mirrors into the new folder,
so keep that one. The old folder is yours to delete once you're sure nothing is missing.

Deleted files take up space until they go. `harbor status` shows how much. To free it sooner, or to be rid
of a photo at once, delete folders in `Recently Deleted` yourself.

## Tailscale

1. Install Tailscale on the Mac (Mac App Store or tailscale.com) and on the iPhone, and sign in to
   the same account on both.
2. Leave it connected on the Mac. `harbor pair` puts the Mac's Tailscale address (`100.x.y.z`) in
   the QR code. If Tailscale isn't connected, it stops and says so: it never pairs over your Wi-Fi.
   You can pass `--host your-mac.your-tailnet.ts.net` to use the MagicDNS name instead, but the IP is
   safer (a MagicDNS name only resolves safely while Tailscale is on on the phone).
3. Harbor listens on port 7878 on the Mac's Tailscale addresses only (100.64.0.0/10 and
   fd7a:115c:a1e0::/48 on the Tailscale interface), never on Wi-Fi or Ethernet, and drops connections
   from anywhere else. If Tailscale disconnects or its address changes, Harbor stops and the
   LaunchAgent starts it again once Tailscale is back. Use Tailscale ACLs if you want to decide which
   of your own devices can reach it.

### `--allow-lan` (not recommended)

Without Tailscale, `harbor serve --allow-lan` (or `harbor install --allow-lan`) listens on every
interface and answers devices on your local network, and `harbor pair --allow-lan` may put the Mac's
local address in the QR code, marked `lan=1`. Both print a warning, and the phone shows one on the
Mac Mirror screen. Outside Tailscale the traffic is **not encrypted**: anyone on the same Wi-Fi can
read the photos you send to the night shift and see which mirror files exist (the mirror itself stays
encrypted). Requests are still signed, so nobody can forge or replay one. Use it only on a network you
trust, and go back to Tailscale (`harbor install`, then `harbor pair`) when you can.

## Draw Things (for the night shift)

Harbor sends each photo to Draw Things' local HTTP API, on the same Mac.

1. Install Draw Things from the Mac App Store, open it and download a model you like.
2. Go to **Settings → Advanced → API Server** and set:
   - **Server Online**: ON
   - **Protocol**: HTTP
   - **Port**: 7860
   - **IP**: localhost only is enough, because Harbor runs on the same Mac
   - **Bridge Mode**: OFF
3. Keep Draw Things open while the night shift runs. `harbor status` shows whether it's answering.

If you changed the port, tell Harbor: `harbor config --drawthings http://127.0.0.1:7861`.
The model comes from the job when the phone names one; otherwise Draw Things uses whatever model is
loaded. Each photo goes through `img2img` at its own size, rounded down to a multiple of 64.

## Troubleshooting

**The phone says it can't reach the Mac.** Run `harbor status`. "Server: not running" means the
agent isn't up: run `harbor install` again and look at `~/Library/Logs/Harbor/harbor.log`. Check that
Tailscale is connected on both devices and that the Tailscale IP matches the one you paired with
(`harbor pair --show`). Make sure the Mac isn't asleep: on a laptop, System Settings → Battery →
Options → "Prevent automatic sleeping on power adapter when the display is off"; on a desktop,
System Settings → Energy.

**"Tailscale isn't connected on this Mac, so Harbor won't start".** Open Tailscale on the Mac, sign
in and connect. The LaunchAgent picks it up within 10 seconds; a `harbor serve` in a terminal needs
starting again (or use `harbor serve --wait`).

**401 / "not paired" on the phone.** The token changed (someone ran `harbor pair`) or Harbor was
never paired. Pair again.

**"This iPhone's clock and your Mac's are more than two minutes apart".** Harbor refuses requests whose time is more than
120 seconds off its own. Turn on automatic date and time on both the iPhone and the Mac.

**"Your Mac only answers devices on your tailnet".** The phone reached Harbor from outside the
tailnet (Tailscale off on the phone). Turn Tailscale on on the iPhone.

**"Update Harbor on your Mac".** The Mac runs a Harbor from before signed requests. Pull, rebuild and
run `harbor install` again.

**The phone forgot the pairing after an update.** Pairings with a local network or `.local` address
aren't accepted any more. Connect Tailscale on the Mac and run `harbor pair`.

**"Another copy of Harbor is already running".** Only one copy can use the data folder at a time, usually
the one that starts at login. Use that one, or run `harbor uninstall` before `harbor serve`. With `--wait`,
Harbor waits for the other copy to stop.

**"Couldn't listen on port 7878".** Another program uses the port. Stop it, or `harbor config --port 7879`
and pair again.

**The agent doesn't start after `install`.** `launchctl print gui/$(id -u)/app.sanctum.harbor` shows
why. If you used `--in-place` from inside Desktop, Documents or Downloads, install without it.

**Night shift says Draw Things isn't answering.** Open Draw Things and check the API Server settings
above. `curl http://127.0.0.1:7860/sdapi/v1/options` should print JSON.

**Uploads fail with 507.** The Mac's disk is nearly full. Harbor keeps at least 256 MB free. Recently
deleted photos count too: see [Getting something back](#getting-something-back).

**Start over.** `harbor uninstall`, then delete `~/Library/Application Support/Harbor` (this deletes
the mirror and any results the phone hasn't collected).

## Development

```sh
swift build
swift test
```

`swift test` needs XCTest, which comes with Xcode; with only the Command Line Tools it may not run,
and CI runs it on GitHub's macOS runners. Harbor uses only Apple frameworks: Foundation, CryptoKit,
Network and Darwin. The QR encoder (byte mode, level M, versions 1–10) is Harbor's own and is
checked against reference matrices from an independent encoder.
