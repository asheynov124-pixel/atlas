# PhotoKit for the Sanctum vault: fast import of originals, then delete from Photos

Research brief, 2026-12-21. Targets iOS 18 and iOS 26. iOS 27 has shipped and changes a few names, noted below.
Sources are developer.apple.com docs, WWDC sessions and Apple Support. Anything not confirmed from a primary Apple source is marked **UNVERIFIED**.

---

## 0. TL;DR, the recommended pipeline

1. Ask for `.readWrite` access with `PHPhotoLibrary.requestAuthorization(for: .readWrite)`. Full access is what makes "import, then delete the originals" work for any photo the user picks.
2. Show `PHPickerViewController` built with `PHPickerConfiguration(photoLibrary: .shared())`. Set `selectionLimit = 0` (unlimited), `preferredAssetRepresentationMode = .current` and a filter of images + videos + Live Photos.
3. Read `result.assetIdentifier` from each result, then `PHAsset.fetchAssets(withLocalIdentifiers:options:)`.
4. For each asset, `PHAssetResource.assetResources(for:)` → choose the original resources (`.photo`, `.alternatePhoto` for RAW, `.pairedVideo` for Live Photos, `.video`). Add `.fullSize*` and `.adjustmentData` only if you want to keep edits.
5. Stream each resource with `PHAssetResourceManager.default().requestData(...)` into the vault's chunked encryptor. Plaintext never touches disk. The simpler alternative is `writeData(for:toFile:...)` to a protected temp file, then encrypt and delete. Set `isNetworkAccessAllowed = true` and a `progressHandler`.
6. Run a bounded number of jobs at once. On iOS 26+, wrap a large import in a `BGContinuedProcessingTask` so it keeps going if the user leaves the app.
7. After every file has been encrypted, written and checked (hash), offer "Delete N items from Photos". Do it as one `performChanges { PHAssetChangeRequest.deleteAssets(fetchResult) }`, which gives one system confirmation alert. The items go to Photos' Recently Deleted for 30 days. Tell the user that, and add a timeout guard for the known iOS 26 hang.
8. Fallback when access is limited or denied: import through `itemProvider` (no PhotoKit access needed). Deleting is then impossible until the user adds those items to the limited selection or grants full access.

---

## 1. Picker: PHPickerViewController (UIKit)

### 1.1 Getting asset identifiers
- Make the configuration with a photo library to get identifiers: "Creating a configuration without a photo library provides only asset data, and doesn't include asset identifiers." `var configuration = PHPickerConfiguration(photoLibrary: .shared())`
  Source: https://developer.apple.com/documentation/PhotoKit/selecting-photos-and-videos-in-ios
- Initializer `init(photoLibrary: PHPhotoLibrary)`, "Creates a new configuration object for a photo library."
  Source: https://developer.apple.com/documentation/photosui/phpickerconfiguration-swift.struct
- WWDC20 sample: `let identifiers = results.compactMap(\.assetIdentifier)` then `PHAsset.fetchAssets(withLocalIdentifiers: identifiers, options: nil)`, commented "Do something with the fetch result if you have Photos Library access".
  Source: https://developer.apple.com/wwdc20/10652 (Meet the new Photos picker, 11:13)
- WWDC21: "Suppose the configuration is initialized with a PHPhotoLibrary object, picker results will contain both item providers and asset identifiers."
  Source: https://developer.apple.com/videos/play/wwdc2021/10046

### 1.2 Important limited-access caveat
- WWDC20 10652: when the app has limited access, "the picker will still show the entire photos library and all photos and videos can be selected by the user. Second no matter what user selects in the picker, PHAssets you can access will not change."
  Source: https://developer.apple.com/wwdc20/10652
  - **Consequence for Sanctum:** with `.limited`, `fetchAssets(withLocalIdentifiers:)` returns only the picked assets that are already in the limited selection. You can't read their `PHAssetResource`s or delete them. Use `itemProvider` to import those (section 5). For deletion, send the user to `presentLimitedLibraryPicker` or to Settings.
- `fetchAssets(withLocalIdentifiers:options:)` returns "A fetch result that contains the requested PHAsset objects, or an empty fetch result if no objects match the request." Always compare `fetchResult.count` with the identifier count.
  Source: https://developer.apple.com/documentation/photos/phasset/fetchassets(withlocalidentifiers:options:)

### 1.3 Configuration fields
| Field | Value for Sanctum | Doc |
|---|---|---|
| `selectionLimit` | `0`. "The default value is 1. Setting the value to 0 sets the selection limit to the maximum that the system supports." | https://developer.apple.com/documentation/photosui/phpickerconfiguration-swift.struct/selectionlimit |
| `preferredAssetRepresentationMode` | `.current`, "The system uses the current representation and avoids transcoding, if possible." Others: `.automatic` ("best representation"), `.compatible` ("most compatible representation if possible"). | https://developer.apple.com/documentation/photosui/phpickerconfiguration-swift.struct/assetrepresentationmode/current and https://developer.apple.com/documentation/photosui/phpickerconfiguration-swift.struct/preferredassetrepresentationmode |
| `selection` | `.ordered` (keeps the user's order) or the default | https://developer.apple.com/documentation/PhotoKit/selecting-photos-and-videos-in-ios |
| `filter` | `.any(of: [.images, .videos, .livePhotos])` (WWDC20 sample shows `.images` and `.any(of: [.videos, .livePhotos])`) | https://developer.apple.com/wwdc20/10652 |
| `preselectedAssetIdentifiers` | optional, for re-opening the picker with the same selection; needs the photoLibrary initializer | https://developer.apple.com/videos/play/wwdc2021/10046 |

- `preferredAssetRepresentationMode` matters only for the `itemProvider` path. PhotoKit resource reads (`PHAssetResourceManager`) always return the stored bytes. **UNVERIFIED**: this is inferred from the API design. The doc says the mode "determines which representation an NSItemProvider uses".
- WWDC23: "Requesting specific content types, like '.jpeg', may still transcode assets even if the encoding policy is set to '.current'." To get originals through the item provider, request a generic type (`.image` / `.movie`). Cinematic videos come back rendered; you need PhotoKit to get their decision points.
  Source: https://developer.apple.com/videos/play/wwdc2023/10107/

---

## 2. SwiftUI PhotosPicker equivalents and limits

- `PhotosPickerItem.itemIdentifier`: "The local identifier of the item." Type is `String?`. "This value is `nil` if you create a Photos picker without a photo library." (iOS 16+)
  Source: https://developer.apple.com/documentation/photosui/photospickeritem/itemidentifier
- An Apple engineer on the forums (Apr 2026): "If you want itemIdentifiers for the chosen items you will need to pass in the shared photo library to the PhotosPicker." The engineer also says that picking an item "does not grant your app access to that photo from the photo library forever".
  Source: https://developer.apple.com/forums/thread/823256
  → Use `PhotosPicker(selection: $items, maxSelectionCount: nil, selectionBehavior: .ordered, matching: .any(of: [.images, .videos, .livePhotos]), preferredItemEncoding: .current, photoLibrary: .shared()) { ... }`. Verified: Apple lists `init(selection: Binding<[PhotosPickerItem]>, maxSelectionCount: Int?, selectionBehavior: PhotosPickerSelectionBehavior, matching: PHPickerFilter?, preferredItemEncoding: PhotosPickerItem.EncodingDisambiguationPolicy, photoLibrary: PHPhotoLibrary, label: () -> Label)`, so the labels and order above are correct and `nil` is a valid `maxSelectionCount`.
  Source: https://developer.apple.com/documentation/photosui/photospicker (Topics → initializers, `init(selection:maxSelectionCount:selectionBehavior:matching:preferredItemEncoding:photoLibrary:label:)`)
- Encoding policy `PhotosPickerItem.EncodingDisambiguationPolicy`: `.automatic`, `.current` ("chooses the current encoding to avoid transcoding, if possible"), `.compatible`.
  Source: https://developer.apple.com/documentation/photosui/photospickeritem/encodingdisambiguationpolicy
- Loading uses `loadTransferable(type:)`, async throws, and "can fail … if the picker tries to download data from iCloud Photos without a network connection." SwiftUI `Image` only supports PNG through Transferable, so you need a custom Transferable.
  Sources: https://developer.apple.com/documentation/photosui/photospickeritem , https://developer.apple.com/documentation/PhotosUI/PhotosPicker
- Embedded/inline picker (iOS 17+) still runs out of process and shows a privacy onboarding the first time.
  Source: https://developer.apple.com/videos/play/wwdc2023/10107/
- Limits for a vault importer:
  - Without `photoLibrary:` there's no identifier, so no PhotoKit resource access and no deletion.
  - `loadTransferable(type: Data.self)` loads the whole file into memory. Use a `FileRepresentation`-based Transferable for video. **UNVERIFIED**: third-party guidance (https://emrldlabs.com/blog/photokit-photospicker-swiftui-non-invasive-media-picker), not an Apple statement.
  - Transferable doesn't hand you the Live Photo's paired video as a separate file the way `PHAssetResource` does. **UNVERIFIED.**
  - **Recommendation:** use `PhotosPicker(..., photoLibrary: .shared())` only to collect identifiers, then do all reads with `PHAssetResourceManager`. Or wrap `PHPickerViewController` in `UIViewControllerRepresentable` for `deselectAssets(withIdentifiers:)` and `updatePicker(using:)` (https://developer.apple.com/documentation/photosui/phpickerviewcontroller).

---

## 3. Authorization

- Request: `PHPhotoLibrary.requestAuthorization(for: .readWrite) { status in … }`. Possible statuses: `.notDetermined`, `.restricted`, `.denied`, `.authorized`, `.limited`.
  Source: https://developer.apple.com/documentation/photokit/delivering-an-enhanced-privacy-experience-in-your-photos-app
- The old `authorizationStatus()` / `requestAuthorization(_:)` "aren't compatible with the limited library and return `.authorized` when the user authorizes your app for limited access only". Always use the `for:` variants.
  Same source.
- Limited mode: "The PhotoKit APIs largely function the same … However … The system automatically adds assets that your app creates with a PHAssetCreationRequest to the user's limited library selection. You can't create or fetch user albums."
  Same source. WWDC20 10641 also says cloud shared assets/albums aren't accessible: https://wwdcnotes.com/documentation/wwdcnotes/wwdc20-10641-handle-the-limited-photos-library-in-your-app (secondary summary of https://developer.apple.com/wwdc20/10641)
- WWDC21: "limited library access is designed to be transparent … PhotoKit APIs should work like normal, behaving like the library only contains the photos that were selected."
  Source: https://developer.apple.com/videos/play/wwdc2021/10046
- Updating the limited selection: `PHPhotoLibrary.shared().presentLimitedLibraryPicker(from:completionHandler:)` (iOS 15+) "provides only the newly selected asset identifiers". "If the user hasn't enabled limited library access mode for your app, calling this method does nothing."
  Source: https://developer.apple.com/documentation/photos/phphotolibrary/presentlimitedlibrarypicker(from:completionhandler:)

### 3.1 Does deleteAssets work with limited access?
- No Apple doc says this explicitly. It follows from "behaving like the library only contains the photos that were selected" (WWDC21 10046): you can delete assets that are in the limited selection (you can fetch them), and you can't delete anything outside it (you can't get a `PHAsset`). **UNVERIFIED** as a direct statement. Test on a device.
- Practical rule for Sanctum: deletion needs a `PHAsset`. With `.limited`, call "Delete from Photos" only for identifiers that `fetchAssets` actually returned. For the rest, show "Allow Sanctum to see these items" (opens `presentLimitedLibraryPicker`) or "Grant Full Access in Settings" (`UIApplication.openSettingsURLString`).
- iOS 26.1+ background upload extensions require full access ("To enable background uploads, you must have both full library access and register the extension"). That confirms full access is the norm for backup-type apps, but the API isn't relevant to a local vault. Note: `setUploadJobExtensionEnabled(_:)` is introduced in iOS 26.1 and **deprecated in iOS 27.0** ("Use -enableUploadJobExtensionWithOptions:error: and -disableUploadJobExtensionWithError: instead"). Don't build on it.
  Source: https://developer.apple.com/documentation/photos/phphotolibrary/setuploadjobextensionenabled(_:)

---

## 4. Reading originals: PHAssetResource / PHAssetResourceManager

### 4.1 Resource types (`PHAssetResourceType`)
Source: https://developer.apple.com/documentation/photos/phassetresourcetype
| Case | Meaning (doc text) | Sanctum use |
|---|---|---|
| `.photo` | "the original photo data" | **always** |
| `.video` | "the original video data" | **always** (video assets) |
| `.audio` | "the original audio data" | rare |
| `.alternatePhoto` | "photo data that isn't the primary form of its asset" (e.g. the RAW in RAW+JPEG; PHAssetResource overview: "A photo asset can contain both JPEG and RAW files") | **always if present** |
| `.fullSizePhoto` | "a modified version of the original photo asset" | if the asset is edited and you want the current look |
| `.fullSizeVideo` | "a modified version of the original video asset" | same |
| `.adjustmentData` | "data for use in reconstructing recent edits" | optional (to keep edits reversible) |
| `.adjustmentBasePhoto` / `.adjustmentBaseVideo` / `.adjustmentBasePairedVideo` | unaltered bases for rebuilding edits | optional |
| `.pairedVideo` (iOS 9.1+) | "the original video data component of a Live Photo asset" | **always for Live Photos** |
| `.fullSizePairedVideo` (iOS 10+) | "the current video data component of a Live Photo asset … current rendered output … for an edited Live Photo"; its still is in `.fullSizePhoto` | if edited |
| `.photoProxy` (iOS 17+) | undocumented (no description on the page); a proxy/preview rendition, not the original | **exclude**. Note that a `switch` over `PHAssetResourceType` must handle it (and `@unknown default`) |

- `PHAssetResource.assetResources(for: PHAsset) -> [PHAssetResource]`: "an edited photo asset contains resources for both the original and edited images, as well as for the PHAdjustmentData object."
  Source: https://developer.apple.com/documentation/photos/phassetresource/assetresources(for:)-27o4l
- Rebuild a Live Photo later with `PHLivePhoto` from exported resources and show it with `PHLivePhotoView`.
  Source: https://developer.apple.com/documentation/photos/phassetresource/assetresources(for:)-2fedw
- Resource metadata: `type`, `assetLocalIdentifier`, `pixelWidth` / `pixelHeight` (`Int`, **iOS 16.0+**). `contentType: UTType` is **iOS 26.0+**. `originalFilename` is **deprecated in iOS 27.0** ("Use filename instead"), replaced by `filename: String?` (**iOS 27.0+**). `uniformTypeIdentifier` is **deprecated in iOS 27.3** (not 27.0), "Use contentType instead". Code pattern: `if #available(iOS 26, *) { resource.contentType } else { UTType(resource.uniformTypeIdentifier) }` and `if #available(iOS 27, *) { resource.filename } else { resource.originalFilename }`.
  Sources: https://developer.apple.com/documentation/photos/phassetresource/contenttype , https://developer.apple.com/documentation/photos/phassetresource/filename , https://developer.apple.com/documentation/photos/phassetresource/originalfilename , https://developer.apple.com/documentation/photos/phassetresource/uniformtypeidentifier , https://developer.apple.com/documentation/photos/phassetresource/pixelwidth
- File size: **iOS 27.0+ adds a public `dataSize: Int?`** ("The size of the resource in bytes … `nil` means the size is unknown, not that it is zero"). Before iOS 27 there is no public property; the common `resource.value(forKey: "fileSize")` is private KVC (**UNVERIFIED** behaviour, App Review risk; don't use it). On iOS 18/26, count bytes as they stream; on iOS 27 use `dataSize` only as an estimate for progress/space checks and still count bytes.
  Source: https://developer.apple.com/documentation/photos/phassetresource/datasize-5lxva

### 4.2 writeData (file) vs requestData (stream)
- `writeData(for:toFile:options:completionHandler:)` (iOS 9+; the completion handler is `@Sendable ((any Error)?) -> Void`; there's also `writeData(for:toFile:options:) async throws`): "Photos progressively writes the data into the specified file. After writing all of the data, or if an error prevents reading all of the data, Photos calls your completionHandler." Callbacks arrive "on an arbitrary serial queue".
  Source: https://developer.apple.com/documentation/photos/phassetresourcemanager/writedata(for:tofile:options:completionhandler:)
  - Target file must not already exist. **UNVERIFIED** (not in the Apple doc; Expo's implementation checks for it first: https://github.com/expo/expo/blob/main/packages/expo-file-system/ios/ExpoFileSystem/FileSystemHelpers.swift). Always write to a fresh UUID path and remove partial files on error.
- `requestData(for:options:dataReceivedHandler:completionHandler:) -> PHAssetResourceDataRequestID` (declared `dataReceivedHandler handler: @escaping (Data) -> Void, completionHandler: @escaping ((any Error)?) -> Void`; no async overload). Both blocks are called "on an arbitrary serial queue": "Photos calls your handler block at least once, progressively providing chunks of data … the complete data … is the concatenation of the data parameters from all calls." Cancel with `cancelDataRequest(_:)`. "Photos can also call the completionHandler block with a non-nil error when the data is complete if the user cancels downloading."
  Sources: https://developer.apple.com/documentation/photos/phassetresourcemanager/requestdata(for:options:datareceivedhandler:completionhandler:) , https://developer.apple.com/documentation/photos/phassetresourcemanager/canceldatarequest(_:)
- **Recommendation:** use `requestData` for Sanctum, so chunks go straight into the streaming AES-GCM/ChaCha encryptor and no plaintext file is created. Chunk size isn't documented (**UNVERIFIED**), so buffer to your segment size (for example 1 MiB). Use `writeData` only if a later step (e.g. AVFoundation thumbnailing) needs a file URL. Then write into a directory with `FileProtectionType.complete` and delete the file right after encrypting.

### 4.3 iCloud ("Optimize iPhone Storage") items
- `PHAssetResourceRequestOptions.isNetworkAccessAllowed`: "If true, and the requested resource data is not stored on the local device, Photos downloads that data from iCloud. To be notified of the download's progress, use the progressHandler … If false (the default) … Photos calls the completionHandler … with an NSError … that the resource requires network access."
  Source: https://developer.apple.com/documentation/photos/phassetresourcerequestoptions/isnetworkaccessallowed
- `progressHandler: PHAssetResourceProgressHandler?` is "called periodically while downloading the asset resource data". It reports download progress (a Double 0–1) and fires only for network downloads. For local files, measure progress from bytes received.
  Source: https://developer.apple.com/documentation/photos/phassetresourcerequestoptions
- Errors to handle (`PHPhotosError.Code`): `.networkAccessRequired` ("Set isNetworkAccessAllowed to true"), `.networkError` (iOS 16+), `.userCancelled`, `.accessUserDenied` (iOS 15+), `.accessRestricted`, `.identifierNotFound`, `.notEnoughSpace`, `.libraryVolumeOffline` / library switched.
  Sources: https://developer.apple.com/documentation/photos/phphotoserror-swift.struct/code , https://developer.apple.com/documentation/photos/phphotoserror-swift.struct/code/networkaccessrequired

### 4.4 Throughput ("lightning quick")
- No Apple-documented concurrency limit. **UNVERIFIED tuning:** run about 4 assets at once (local) and 2–3 when iCloud downloads are involved. Use a `TaskGroup` with a semaphore-style gate, sort small photos first so the UI fills quickly, and stream videos separately.
- Do the work off the main actor. Callbacks are already on an arbitrary serial queue (docs above).
- Thumbnails: make the vault thumbnail from the first decoded image at import time (`CGImageSourceCreateThumbnailAtIndex`) so you don't decode twice. **UNVERIFIED** perf claim (standard ImageIO practice).
- Long imports, iOS 26+: `BGContinuedProcessingTaskRequest(identifier:title:subtitle:)` "needs to occur as a result of a person's action"; the system "displays the job … in a Live Activity"; the task must report `progress` or it may be expired. Identifier rule (from the initializer doc): "the prefix of the identifier must at least contain the bundle ID of the submitting application, followed by optional semantic context, and finally ending with `.*`", e.g. `com.foo.MyApplication.continuedProcessingTask.*`, and "a submitted identifier is of the form `com.foo.MyApplication.continuedProcessingTask.HD830D`". So the wildcard goes in `BGTaskSchedulerPermittedIdentifiers`, and the identifier you pass to the request replaces `*` with a concrete per-job suffix (e.g. a UUID). The doc also says `earliestBeginDate` "is ignored", and "Successful creation of this object does not guarantee successful submission to the scheduler." Not available in the Simulator (third-party report, **UNVERIFIED**).
  Source: https://developer.apple.com/documentation/backgroundtasks/bgcontinuedprocessingtaskrequest/init(identifier:title:subtitle:)
  Sources: https://developer.apple.com/documentation/backgroundtasks/bgcontinuedprocessingtaskrequest , https://developer.apple.com/documentation/BackgroundTasks/performing-long-running-tasks-on-ios-and-ipados , https://developer.apple.com/videos/play/wwdc2025/227
- iOS 18: no continued-processing API. Use `UIApplication.beginBackgroundTask(expirationHandler:)` for a short grace period, and make the import resumable (persist a per-asset queue with state). **UNVERIFIED**: exact grace time (historically about 30 s).

---

## 5. Fallback path without PhotoKit access (denied / limited)
- `PHPickerResult.itemProvider` works without any library authorization (WWDC20 10652: PHPicker "Doesn't require the user to grant photo library access"). Use `itemProvider.loadFileRepresentation(forTypeIdentifier: UTType.image/.movie.identifier)` with `.current`. You get a temp file you must copy before the callback returns. **UNVERIFIED** detail of NSItemProvider semantics; not re-checked in this pass.
- Live Photos through the item provider: `PHLivePhoto` can be loaded as an object, but getting the raw `.pairedVideo` file isn't documented on this path. **UNVERIFIED.**
- You can't delete with this path. Show "Delete from Photos" as unavailable, with a "Grant access" call to action.

---

## 6. Deleting from Photos after import

### 6.1 API and the system confirmation
- `PHAssetChangeRequest.deleteAssets(_ assets: NSFastEnumeration)`, "Call this method within a photo library change block."
  Source: https://developer.apple.com/documentation/photos/phassetchangerequest/deleteassets(_:)
- `performChanges(_:completionHandler:)`: "For each call to this method, iOS shows an alert asking the user for permission to edit the contents of the photo library. If your app needs to submit several changes at once, combine them into a single change block." Both blocks run on an arbitrary serial queue.
  Sources: https://developer.apple.com/documentation/photos/phphotolibrary/performchanges(_:completionhandler:) , https://developer.apple.com/documentation/photokit/requesting-changes-to-the-photo-library
- The alert can't be suppressed. Apple has no API for it. The forum description is a dialog with "Don't Allow" / "Delete" (https://developer.apple.com/forums/thread/732820). **UNVERIFIED** that there's no private bypass; treat it as impossible.
- When the user taps "Don't Allow", the completion handler gets `success == false`. The exact error code (expected `PHPhotosError.userCancelled`, raw 3072) is **UNVERIFIED**. Treat any `false` as "user declined, keep both copies".
- **Design:** one change block for the whole batch, so a single alert covers 3 or 3,000 items. Show Sanctum's own pre-sheet first ("Your N items are encrypted in Sanctum. Delete the originals from Photos?").

### 6.2 Recently Deleted
- "When you delete photos and videos, they go to your Recently Deleted album for 30 days. After 30 days, they'll be permanently deleted." With iCloud Photos the deletion applies on all devices. Since iOS 16 the album is locked with Face ID/Touch ID/passcode by default.
  Source: https://support.apple.com/en-us/104967
- "If you exceed your iCloud storage limit, your device immediately removes any photos and videos you delete and they won't be available for recovery in your Recently Deleted album."
  Source: https://support.apple.com/en-us/108922
- There's no public PhotoKit API to empty Recently Deleted. **UNVERIFIED** (no such API in the docs reviewed). Sanctum should tell the user: "Originals are in Photos → Recently Deleted for 30 days. Empty it there for full privacy." Offer a deep link if one exists (**UNVERIFIED**; there's no documented URL scheme for it).

### 6.3 Known reliability issue (iOS 26)
- Developer reports say that since iOS 26, on some devices, `deleteAssets` never shows the alert and never calls the completion handler. After that, further PhotoKit change requests in the process also stall. Reported with full access. Earlier reports go back to iOS 12–16.
  Sources: https://developer.apple.com/forums/thread/806349 (Nov 2025; page failed to load on 2026-12-21, content from search excerpt) and https://developer.apple.com/forums/thread/732820
- **Mitigation:** wrap the call in a timeout (e.g. 60 s with no alert/completion → mark "pending, retry later"). Never block the import queue on it. Never mark the vault copy as "safe to treat as only copy" based on the delete result alone. Verify on the next launch with `fetchAssets(withLocalIdentifiers:)` (an empty result means it was deleted).

### 6.4 Safety ordering (Sanctum requirement)
1. Encrypt and write to the vault, fsync, compute SHA-256 of the plaintext stream, store it in the DB, and decrypt-verify (or check the AEAD tag) one segment.
2. Only then add the identifier to the "eligible for deletion" list.
3. Delete in one batch. On success, keep the identifiers in a 30-day "in Recently Deleted" record so the UI can remind the user.

---

## 7. Info.plist / capabilities
| Key | Value | Source |
|---|---|---|
| `NSPhotoLibraryUsageDescription` | Required for read/write PhotoKit. Missing key → crash ("Attempting to access the Photos library without a valid usage description causes your app to crash") | https://developer.apple.com/documentation/photokit/delivering-an-enhanced-privacy-experience-in-your-photos-app |
| `NSPhotoLibraryAddUsageDescription` | Only if you export from the vault back to Photos with `.addOnly` | same |
| `PHPhotoLibraryPreventAutomaticLimitedAccessAlert` | Boolean `YES`, stops iOS from showing the "update selection" prompt once per launch; you show `presentLimitedLibraryPicker` yourself | https://developer.apple.com/documentation/photos/phauthorizationstatus/limited |
| `BGTaskSchedulerPermittedIdentifiers` | e.g. `com.yourco.sanctum.import.*` (wildcard; the prefix must contain the app's real bundle ID) for `BGContinuedProcessingTask` on iOS 26. Submit requests as `com.yourco.sanctum.import.<UUID>` | https://developer.apple.com/documentation/backgroundtasks/bgcontinuedprocessingtaskrequest/init(identifier:title:subtitle:) , https://developer.apple.com/videos/play/wwdc2025/227 , https://developer.apple.com/documentation/uikit/using-background-tasks-to-update-your-app |
| `NSFaceIDUsageDescription` | (for the vault lock, not PhotoKit) | not researched here |

Note: PHPicker / PhotosPicker alone need no usage-description key, because they run out of process (WWDC20 10652, WWDC23 10107).

---

## 8. Reference skeleton (Swift, iOS 18+)

```swift
import Photos
import PhotosUI

// 1. Picker
func makePicker(delegate: PHPickerViewControllerDelegate) -> PHPickerViewController {
    var config = PHPickerConfiguration(photoLibrary: .shared())
    config.selectionLimit = 0
    config.selection = .ordered
    config.filter = .any(of: [.images, .videos, .livePhotos])
    config.preferredAssetRepresentationMode = .current
    let picker = PHPickerViewController(configuration: config)
    picker.delegate = delegate
    return picker
}

// 2. Resources to import
func resourcesToImport(for asset: PHAsset, keepEdits: Bool) -> [PHAssetResource] {
    let all = PHAssetResource.assetResources(for: asset)
    var wanted: Set<PHAssetResourceType> = [.photo, .video, .alternatePhoto, .pairedVideo, .audio]
    if keepEdits { wanted.formUnion([.fullSizePhoto, .fullSizeVideo, .fullSizePairedVideo, .adjustmentData]) }
    return all.filter { wanted.contains($0.type) }
}

// 3. Stream one resource into an encryptor (no plaintext on disk)
func stream(_ resource: PHAssetResource,
            into sink: @escaping @Sendable (Data) throws -> Void,
            progress: @escaping @Sendable (Double) -> Void) async throws {
    let opts = PHAssetResourceRequestOptions()
    opts.isNetworkAccessAllowed = true
    opts.progressHandler = { p in progress(p) }          // iCloud download only
    try await withTaskCancellationHandler {
        try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Void, Error>) in
            var sinkError: Error?
            _ = PHAssetResourceManager.default().requestData(for: resource, options: opts,
                dataReceivedHandler: { chunk in
                    guard sinkError == nil else { return }
                    do { try sink(chunk) } catch { sinkError = error }
                },
                completionHandler: { err in
                    if let e = sinkError ?? err { cont.resume(throwing: e) } else { cont.resume() }
                })
            // store requestID somewhere to cancel; omitted for brevity
        }
    } onCancel: { /* PHAssetResourceManager.default().cancelDataRequest(id) */ }
}

// 4. Delete in ONE change block (one system alert), with a timeout guard.
// NOTE: do not use withTaskGroup for the timeout. A task group always waits for all
// child tasks before it returns, and cancelling a child does not resume a pending
// CheckedContinuation, so a hung performChanges would hang the group forever.
// Instead, resume one continuation from whichever fires first.
final class ResumeOnce<T: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var cont: CheckedContinuation<T, Never>?
    init(_ c: CheckedContinuation<T, Never>) { cont = c }
    func resume(_ value: T) {
        lock.lock(); let c = cont; cont = nil; lock.unlock()
        c?.resume(returning: value)
    }
}

/// true = deleted, false = user declined or error, nil = timed out (treat as "pending", re-verify later)
func deleteOriginals(localIDs: [String], timeout: Duration = .seconds(90)) async -> Bool? {
    let assets = PHAsset.fetchAssets(withLocalIdentifiers: localIDs, options: nil)
    guard assets.count > 0 else { return true } // already gone
    return await withCheckedContinuation { (c: CheckedContinuation<Bool?, Never>) in
        let once = ResumeOnce(c)
        PHPhotoLibrary.shared().performChanges({
            PHAssetChangeRequest.deleteAssets(assets)
        }, completionHandler: { ok, _ in once.resume(ok) })
        Task { try? await Task.sleep(for: timeout); once.resume(nil) } // iOS 26 hang guard
    }
}
```
(Skeleton is illustrative. The `sinkError` capture needs proper `Sendable` handling in Swift 6. In the timeout case the PhotoKit completion may still arrive later; `ResumeOnce` ignores it, so re-check with `fetchAssets(withLocalIdentifiers:)` on next launch. `performChanges` also has an `async throws` overload, but it has no timeout, so don't use it for the delete step.)

---

## 9. Open questions to test on device
1. With `.limited`: can `deleteAssets` delete an asset inside the limited selection? (Expected yes; **UNVERIFIED**.)
2. Error code when the user taps "Don't Allow" on the delete alert (expected `.userCancelled` 3072; **UNVERIFIED**).
3. Chunk sizes and the best concurrency for `requestData` on iPhone 15/16/17 with local vs iCloud originals.
4. Whether `writeData` fails if the destination exists (**UNVERIFIED**).
5. Whether `BGContinuedProcessingTask` keeps PhotoKit iCloud downloads running when the app is in the background.
6. ~~Exact `PhotosPicker` initializer signature~~ Resolved: confirmed from Apple docs (see section 2).

---

## Verification

Re-checked on 2026-12-21 against Apple's documentation JSON (`developer.apple.com/tutorials/data/documentation/<path>.json`, the data behind the doc pages linked above). Items picked as the ones most likely to break code.

**Confirmed as written**
1. `PHPickerConfiguration.init(photoLibrary:)` (iOS 14), `selectionLimit` (default 1, 0 = system max), `selection` (iOS 15), `preferredAssetRepresentationMode` / `.current` (iOS 14; the mode "determines which representation an NSItemProvider uses").
2. `PhotosPickerItem.itemIdentifier: String?` (iOS 16), `nil` without a photo library.
3. `PHPhotoLibrary.requestAuthorization(for:handler:)` (iOS 14, plus an `async` overload) and `presentLimitedLibraryPicker(from:completionHandler:)` (iOS 15, handler gets `[String]`; plus an `async` overload). `PHPhotoLibraryPreventAutomaticLimitedAccessAlert` = Boolean `true` (doc on `PHAuthorizationStatus.limited`).
4. `PHAssetResourceManager.requestData(...)` and `writeData(...)` signatures, the "arbitrary serial queue" callbacks, and the `async throws` overload of `writeData`.
5. `PHAssetResourceRequestOptions.isNetworkAccessAllowed` and `progressHandler` (`PHAssetResourceProgressHandler = (Double) -> Void`, 0.0–1.0, only for downloads).
6. `PHPhotosError.Code` cases: `.networkAccessRequired`, `.networkError` (iOS 16), `.userCancelled` (iOS 13), `.accessUserDenied` / `.accessRestricted` / `.identifierNotFound` / `.notEnoughSpace` (iOS 15), `.libraryVolumeOffline`. Other cases exist too (`.limitExceeded`, `.missingResource`, `.invalidResource`, `.operationInterrupted`, `.internalError`, …).
7. `PHAssetChangeRequest.deleteAssets(_: any NSFastEnumeration)` (a `PHFetchResult` works) and the `performChanges` quote "For each call to this method, iOS shows an alert…".
8. `PHAssetResourceType` cases and availability of `.pairedVideo` (iOS 9.1) and `.fullSizePairedVideo` (iOS 10); `contentType` iOS 26.0; `filename` iOS 27.0; `originalFilename` deprecated 27.0.
9. `BGContinuedProcessingTaskRequest` and `init(identifier:title:subtitle:)` are iOS 26.0.

**Corrected**
1. `uniformTypeIdentifier` is deprecated in **iOS 27.3**, not 27.0 (replacement `contentType`).
2. "No public file size" was wrong for iOS 27: `PHAssetResource.dataSize: Int?` exists from **iOS 27.0** (`nil` = unknown).
3. `pixelWidth` / `pixelHeight` availability added (iOS 16.0).
4. `.photoProxy` (iOS 17) was missing from the resource-type table; exhaustive switches must handle it.
5. `setUploadJobExtensionEnabled(_:)` is deprecated in iOS 27.0 (replacements named in the doc).
6. `BGContinuedProcessingTaskRequest` identifiers: the brief only said "wildcard". The doc says the wildcard goes in Info.plist and the submitted identifier must be concrete (`….continuedProcessingTask.HD830D`). Section 4.4 and the Info.plist table are updated.
7. The `PhotosPicker(..., photoLibrary:)` initializer is now confirmed (UNVERIFIED removed; open question 6 closed).
8. **Bug in the skeleton's delete timeout:** `withTaskGroup` waits for every child task before it returns, and `cancelAll()` doesn't resume a pending `CheckedContinuation`. So if `performChanges` hangs, the whole function hung too and the "timeout" never fired. I replaced it with a single continuation resumed once by whichever comes first, the completion or the timer. The return type is now `Bool?` (`nil` = timed out). The Swift concurrency reasoning is mine, not from an Apple page.

**Still UNVERIFIED (not re-checked or no primary source):** the raw value 3072 for `.userCancelled` and which error comes back after "Don't Allow"; deleting inside a limited selection; `writeData` failing on an existing file; the Simulator not supporting `BGContinuedProcessingTask`; the forum reports of the iOS 26 delete hang (thread 806349 still not loaded).
