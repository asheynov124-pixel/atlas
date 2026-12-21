# Integration: intelligence (on-device similar photos, clean-up, captions, semantic search)

Everything here runs on this iPhone: Vision feature prints, Natural Language word embeddings and,
on iOS 26 devices with Apple Intelligence turned on, Apple's on-device language model (Foundation
Models). Nothing is uploaded and no new entitlements, Info.plist keys or packages are needed.

## 1. Move the staged files into place

| Staging path | Final path |
| --- | --- |
| `Staging/Sanctum/Core/Intelligence/IntelligenceText.swift` | `Sanctum/Core/Intelligence/IntelligenceText.swift` |
| `Staging/Sanctum/Core/Intelligence/IntelligenceSidecar.swift` | `Sanctum/Core/Intelligence/IntelligenceSidecar.swift` |
| `Staging/Sanctum/Core/Intelligence/FeaturePrinter.swift` | `Sanctum/Core/Intelligence/FeaturePrinter.swift` |
| `Staging/Sanctum/Core/Intelligence/SimilarFinder.swift` | `Sanctum/Core/Intelligence/SimilarFinder.swift` |
| `Staging/Sanctum/Core/Intelligence/Captioner.swift` | `Sanctum/Core/Intelligence/Captioner.swift` |
| `Staging/Sanctum/Core/Intelligence/SemanticSearch.swift` | `Sanctum/Core/Intelligence/SemanticSearch.swift` |
| `Staging/Sanctum/Core/Intelligence/IntelligenceEngine.swift` | `Sanctum/Core/Intelligence/IntelligenceEngine.swift` |
| `Staging/Sanctum/UI/Cleanup/CleanupComponents.swift` | `Sanctum/UI/Cleanup/CleanupComponents.swift` |
| `Staging/Sanctum/UI/Cleanup/CleanupView.swift` | `Sanctum/UI/Cleanup/CleanupView.swift` |
| `Staging/Sanctum/UI/Cleanup/SimilarStrip.swift` | `Sanctum/UI/Cleanup/SimilarStrip.swift` |
| `Staging/SanctumTests/IntelligenceTests.swift` | `SanctumTests/IntelligenceTests.swift` |

XcodeGen already picks up every `.swift` file under `Sanctum/` and `SanctumTests/`, so `project.yml`
needs no change (see section 7 for one optional linker flag).

## 2. Start after unlock — `Sanctum/App/AppContracts.swift`, `openSession(startBackgroundWork:)`

At the very end of the function, directly after the existing block

```swift
        if startBackgroundWork, store.settings.searchIndexingEnabled {
            indexTask = Task(priority: .low) {
                await indexer.indexPendingItems()
            }
        }
```

insert

```swift
        if startBackgroundWork {
            Intelligence.start(store: store)
        }
```

`Intelligence.start` returns at once. The work runs in a `.background`-priority task in batches of 6,
pauses in Low Power Mode or when the device is hot, and waits for the search indexer's Vision tokens
before captioning an item. Feature prints run even when "search indexing" is off (they only power
Clean Up and the Similar strip); captions follow `store.settings.searchIndexingEnabled`.

## 3. Stop on lock and erase — same file

In `lockNow()`, insert as the first line after `indexer?.cancel()`:

```swift
        Intelligence.stop()
```

In `eraseEverything()`, insert as the first line after `indexer?.cancel()`:

```swift
        Intelligence.stop()
```

`stop()` cancels the work, saves the encrypted sidecar one last time, and drops every feature print,
sharpness score and embedding cache from memory. Without this hook the engine only lets go when the
store is deallocated (it holds the store weakly), so prints could stay in memory after lock.

## 4. Collections entry — `Sanctum/UI/Collections/CollectionsView.swift`, `body`

Change

```swift
                VStack(alignment: .leading, spacing: 26) {
                    header
                    smartSection
                    albumsSection
                }
```

to

```swift
                VStack(alignment: .leading, spacing: 26) {
                    header
                    CleanupEntryCard()
                    smartSection
                    albumsSection
                }
```

`CleanupEntryCard` is a `NavigationLink` that pushes `CleanupView()` inside Collections' own
`NavigationStack`. (`CleanupView` never creates its own stack; push it from any stack you like.)

## 5. Similar strip in the viewer's info sheet — `Sanctum/UI/Viewer/ViewerInfoSheet.swift`, `content(item:store:)`

Change

```swift
                tagsSection(item)
            }
            .padding(Theme.gutter)
```

to

```swift
                tagsSection(item)

                SimilarStrip(itemID: item.id) { id in
                    dismiss()
                    CleanupNavigation.open(id, app: app)
                }
            }
            .padding(Theme.gutter)
```

(`dismiss` and `app` already exist in `ViewerInfoSheet`.) The strip hides itself when nothing is
similar. Opening an item it shows switches to the Library tab and posts the existing
`sanctum.openItem` notification, exactly like the Studio and private camera do.

## 6. Semantic search — `Sanctum/UI/Search/SearchView.swift`

Add one state property next to `@State private var resultIDs: [UUID] = []`:

```swift
    @State private var expandedTerms: [String] = []
```

In the `.task(id: SearchKey(query: trimmedQuery, indexed: indexed))` block, replace

```swift
            resultIDs = SearchIndexer.search(text, in: store.library).map(\.id)
            searchedQuery = text
```

with

```swift
            let result = await SemanticSearch.search(text, among: store.library)
            guard !Task.isCancelled else { return }
            resultIDs = result.items.map(\.id)
            expandedTerms = result.expandedTerms
            searchedQuery = text
```

and in the `if text.isEmpty { ... }` branch above it add `expandedTerms = []`.

Direct matches (the existing `SearchIndexer.search` ranking, unchanged) always come first; items found
only through on-device synonyms ("beach" → coast, shore) follow. Optionally show
`SemanticSearchHint(terms: expandedTerms)` under the results header so people can see why an item
matched. A synchronous `SemanticSearch.search(_:in:)` also exists if an `await` is unwelcome there; the
async variant warms the word-embedding cache off the main thread first.

## 7. Build notes

- Feature prints are pinned to `VNGenerateImageFeaturePrintRequestRevision2` (iOS 17+). If a future
  revision changes, prints are discarded and recomputed automatically (only captions are kept).
- `Captioner.swift` uses Foundation Models under `#if canImport(FoundationModels)` and
  `@available(iOS 26.0, *)`, and checks `SystemLanguageModel.default.availability` before use. With the
  iOS 26 SDK the framework should be weak-linked automatically for the iOS 18 deployment target. If an
  iOS 18–25 device ever crashes at launch with "Library not loaded: FoundationModels", add to
  `project.yml` under the app target's `settings.base`:
  `OTHER_LDFLAGS: ["$(inherited)", "-weak_framework", "FoundationModels"]`.
- Storage: one encrypted file per vault slot, `<slot dir>/intelligence.snc` (SNC1, key derived with
  HKDF-SHA256 from the slot master key, info `"sanctum.intelligence"`, complete file protection). It is
  safe to delete; it is rebuilt from the vault. Erasing the vault removes it with the slot directory.
- Logging records only error type names, never file names, tokens, captions or keys.
