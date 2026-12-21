# Integration: harbor-mac (the Mac companion "Harbor")

Harbor is a standalone Swift package at `sanctum/Harbor/`. It is not part of the Xcode project, so
`project.yml`, `Sanctum/` and `SanctumTests/` need no changes. It implements the server side of
`docs/HARBOR_PROTOCOL.md` using only Apple frameworks (Foundation, CryptoKit, Network, Darwin).
`Harbor/README.md` is the user-facing guide (install in three commands, Tailscale, Draw Things,
troubleshooting).

## 1. Files (all final locations)

| Path | What it is |
|---|---|
| `Harbor/Package.swift` | tools 5.9, macOS 14; products `harbor` (executable) and `HarborCore` (library); test target `HarborCoreTests` |
| `Harbor/Sources/HarborCore/*.swift` | everything testable: HTTP parsing and server, routes, auth, mirror store, SNX1, night shift, Draw Things client, QR encoder, LaunchAgent, config |
| `Harbor/Sources/harbor/*.swift` | the CLI: `serve`, `pair`, `status`, `config`, `install`, `uninstall`, `version` |
| `Harbor/Tests/HarborCoreTests/*.swift` | 80 XCTest cases |
| `Harbor/README.md`, `Harbor/.gitignore` | docs; ignores `.build/` |

## 2. CI job to add

Add this job to `.github/workflows/sanctum.yml`, next to `build`. It runs only Swift, so it needs
neither XcodeGen nor a simulator. The workflow's existing `paths: ["sanctum/**", …]` triggers
already cover `sanctum/Harbor/**`.

```yaml
  harbor:
    runs-on: macos-26
    timeout-minutes: 20
    defaults:
      run:
        working-directory: sanctum/Harbor
    steps:
      - uses: actions/checkout@v5

      - name: Select newest Xcode
        run: |
          XC=$(ls -d /Applications/Xcode_*.app | sort -V | tail -1)
          sudo xcode-select -s "$XC"
          swift --version

      - name: Build
        run: swift build

      - name: Test
        run: swift test

      - name: Release build
        run: swift build -c release && .build/release/harbor version
```

The task asked for the minimal form `cd sanctum/Harbor && swift build && swift test`; the job above
is exactly that plus a release build, because that's what users run.

## 3. Protocol addition: `GET /v1/vaults`

The phone's "Restore from Mac" (`Staging/Sanctum/Core/Harbor/HarborClient.swift`,
`HarborVaultSummary`) calls `GET /v1/vaults` to find mirrored vaults on a fresh phone. The spec
didn't list it, so Harbor adds it with the shape the phone expects:

```
GET /v1/vaults → {"vaults":[{"id":"<lowercase uuid>","files":12,"bytes":123,"updatedAt":"2027-01-01T00:00:00Z"}]}
```

Newest first, no hashing (cheap). Suggested line for the endpoint table in
`docs/HARBOR_PROTOCOL.md`:

```
| GET | `/v1/vaults` | → `{"vaults":[{"id":"…","files":12,"bytes":123,"updatedAt":"…"}]}`, newest first (for Restore from Mac) |
```

## 4. Behaviour the phone side can rely on

- **Pairing line:** `sanctum-harbor://pair?host=<ip>:<port>&token=<base64url>&name=<percent-encoded>`.
  Every value is percent-encoded with the RFC 3986 unreserved set. The line is at most 200 bytes;
  long Mac names are shortened to fit. Token: 32 random bytes, base64url without padding (43 chars).
- **Auth:** `Authorization: Bearer <token>` (scheme is case-insensitive). Missing, wrong or not-yet-paired
  → 401 with `WWW-Authenticate: Bearer` and `{"error":"…"}`. Re-pairing on the Mac takes effect
  without a restart.
- **Errors** are JSON `{"error":"…"}`: 400 bad path/id/body, 404 unknown route or missing file/job/item,
  405 with `Allow`, 411 PUT without `Content-Length`, 413 too large (8 GiB per file, 256 MiB per job
  body), 422 SHA-256 mismatch, 429 too many queued jobs (20), 431 headers over 16 KB, 501
  `Transfer-Encoding`, 503 shutting down, 507 disk full (Harbor keeps 256 MB free).
- **PUT** needs `X-Sanctum-SHA256` (64 hex digits, either case) and `Content-Length`;
  `Expect: 100-continue` is honoured. The old file stays in place until the new one is verified,
  synced (`F_FULLFSYNC`) and renamed. DELETE is idempotent (204 even if the file was gone).
- **GET file** answers `Content-Length` and `X-Sanctum-SHA256` (lowercase hex).
- **`{vault}`** is accepted in either case and normalised to lowercase; `{path}` may use literal `/` or
  `%2F`. Harbor also refuses `.` segments.
- **Night shift:** `POST /v1/jobs` → `{"jobID":"<lowercase uuid>"}`; one job runs at a time, items one
  by one. `style` fields are optional (defaults: strength 0.45, steps 24, guidance 5.5, seed -1,
  model ""), clamped to sane ranges. Status messages are plain English. If Draw Things can't be
  reached (after two 10-second retries), the job fails with a message saying so; a single bad item is
  counted and the job carries on. Finished jobs are forgotten after 24 hours or when Harbor restarts.
- **SNX1 results:** header `{"kind":"photo","uti":"public.png" (or "public.jpeg" if Draw Things
  returned JPEG),"source":"studio","createdAt":…,"filename":"Night shift <8 hex>.png",
  "parentItemID":"<source item>","generation":{"providerID":"drawthings-nightshift","model":…,
  "prompt":…,"negativePrompt" and "seed" (only when set),"parameters":{"strength","steps","guidance",
  "width","height","shift":"night"} (all strings),"parentItemID":…,"createdAt":…}}`. `generation` always carries `parameters` and `createdAt`,
  so it also decodes as `GenerationMeta` with a plain `JSONDecoder` using `.iso8601` dates. All dates
  are ISO-8601 without fractional seconds (`2027-01-15T08:00:00Z`). UUIDs (`parentItemID`, in the header and in
  `generation`) are written lowercase, the same as the phone writes them. Keys are sorted, and slashes are not escaped.
- **Shared SNX1 vector:** `SNX1Tests.testOpensTheSharedVector` opens a 569-byte blob that was sealed independently with
  Python `cryptography` from fixed keys and nonce. The phone's `InboxSharedVectorTests` opens the same bytes.

## 5. How it was checked

No Mac was used. On Linux (Swift 6.0.3, Swift 5 language mode):
- All of `HarborCore` and the CLI build without warnings, with `swift-crypto` standing in for CryptoKit
  and a stub in place of `HTTPServer.swift`; all 80 tests pass.
- `HTTPServer.swift` (Network.framework) type-checks against a hand-written stub of the Network API;
  it has not run against the real framework yet.
- The CLI ran end to end (`pair`, `status`, `config`). The printed QR codes decode to the exact
  pairing line with ZXing, and the encoder's matrices match the Python `qrcode` package bit for bit
  (versions 1 and 8).

The first macOS CI run is the real compile of `HTTPServer.swift`; fix whatever it reports there.
