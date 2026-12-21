# Sanctum: SwiftUI design APIs for iOS 26 (fallback to iOS 18), plus toolchain and CI

Researched 2026-12-21. Sources are developer.apple.com and github.com/actions/runner-images. Facts not confirmed from a primary source are marked **UNVERIFIED**. Code blocks marked "sketch" are my own patterns, not copied from Apple.

---

## 0. TL;DR for the build

- **Deployment target iOS 18.0; build with the iOS 26 SDK or later.** Every iOS 26 API below sits behind `if #available(iOS 26, *)`. A handful of iOS 18 APIs already give us most of the "beats Photos" feel: zoom transitions, `ScrollPosition`, `onScrollGeometryChange`, `MeshGradient` and `Tab(role: .search)`.
- **App Store rule:** since 2026-04-28, uploads must be built with Xcode 26 or later against the iOS 26 SDK. Since 2026-09-09, apps must target iOS 13 or later. Source: https://developer.apple.com/news/upcoming-requirements/
- **The current toolchain is Xcode 27.x (iOS 27 SDK).** Xcode 26.6 is the last 26.x and ships the iOS 26.5 SDK. Either one satisfies the App Store rule.
- **CI:** the `macos-26` label (= `macos-latest`, arm64) defaults to **Xcode 26.6**. Xcode 27 lives on a separate `xcode-27` label. Don't use `macos-15` for this app: its default is Xcode 16.4 and its newest is 26.3.
- **Heads-up for iOS 27:** `ImageCreator` (programmatic Image Playground) is **deprecated as of iOS 27.0**. Use `imagePlaygroundSheet` / `ImagePlaygroundViewController` only.
- **Point-release gates (verified, see Verification):** `tabViewBottomAccessory(isEnabled:content:)` needs iOS 26.1, `imagePlaygroundGenerationStyle` needs iOS 18.4, `imagePlaygroundOptions` needs iOS 26.4, and `crossFade` / `AnyNavigationTransition` need iOS 27.0. `sharedBackgroundVisibility` is a `ToolbarContent` modifier on iOS 26.0.

---

## 1. Liquid Glass (iOS 26.0+)

All of these are listed as **iOS 26.0+, iPadOS 26.0+, Mac Catalyst 26.0+, macOS 26.0+, tvOS 26.0+, watchOS 26.0+**.

| API | Declaration (from docs) | Source |
|---|---|---|
| `glassEffect(_:in:)` | `func glassEffect(_ glass: Glass = .regular, in shape: some Shape = DefaultGlassEffectShape()) -> some View` | https://developer.apple.com/documentation/swiftui/view/glasseffect(_:in:) |
| `GlassEffectContainer` | `@MainActor @preconcurrency struct GlassEffectContainer<Content> where Content : View`; `init(spacing: CGFloat? = nil, content: () -> Content)` (spacing is optional, default `nil`) | https://developer.apple.com/documentation/swiftui/glasseffectcontainer |
| `Glass` | `static var regular`, `static var clear`, `static var identity` (no effect); `func tint(_ color: Color?) -> Glass`; `func interactive(_ isEnabled: Bool = true) -> Glass` | https://developer.apple.com/documentation/swiftui/glass |
| `glassEffectID(_:in:)` | `func glassEffectID(_ id: (some Hashable & Sendable)?, in namespace: Namespace.ID) -> some View` | https://developer.apple.com/documentation/swiftui/view/glasseffectid(_:in:) |
| `glassEffectUnion(id:namespace:)` | `func glassEffectUnion(id: (some Hashable & Sendable)?, namespace: Namespace.ID) -> some View`; merges several glass shapes into one | https://developer.apple.com/documentation/swiftui/applying-liquid-glass-to-custom-views |
| `glassEffectTransition(_:)` / `GlassEffectTransition` | `func glassEffectTransition(_ transition: GlassEffectTransition) -> some View`. Members: `.matchedGeometry` (default within the container spacing), `.materialize` (shapes farther apart), `.identity` | same article |
| `.buttonStyle(.glass)` | `static var glass: GlassButtonStyle` | https://developer.apple.com/documentation/swiftui/primitivebuttonstyle/glass |
| `.buttonStyle(.glassProminent)` | `static var glassProminent: GlassProminentButtonStyle`. Docs say it is "similar to the borderedProminent style". | https://developer.apple.com/documentation/swiftui/primitivebuttonstyle/glassprominent |
| `.buttonStyle(.glass(_:))` | `static func glass(_ glass: Glass) -> Self` (configurable variant), iOS 26.0+ | https://developer.apple.com/documentation/swiftui/primitivebuttonstyle/glass(_:) |
| `DefaultGlassEffectShape` | "The default shape applied by glass effects, a capsule." | GlassEffectContainer page |
| `backgroundExtensionEffect()` | `@MainActor func backgroundExtensionEffect() -> some View`, **iOS 26.0+** (verified). Mirrors and blurs a view into the safe-area edges (good for a hero photo under the sidebar or toolbar). | https://developer.apple.com/documentation/swiftui/view/backgroundextensioneffect() |
| `scrollEdgeEffectStyle(_:for:)` | iOS 26.0+; `func scrollEdgeEffectStyle(_ style: ScrollEdgeEffectStyle?, for edges: Edge.Set) -> some View`; styles `.automatic`, `.hard`, `.soft` | https://developer.apple.com/documentation/swiftui/view/scrolledgeeffectstyle(_:for:) |

Apple guidance, quoted or paraphrased from "Applying Liquid Glass to custom views" (https://developer.apple.com/documentation/swiftui/applying-liquid-glass-to-custom-views):
- Put multiple glass views in one `GlassEffectContainer` for "the best rendering performance". The container also lets them blend and morph.
- Container `spacing` controls morphing: "The larger the spacing value on the container, the sooner the Liquid Glass effects behind views blend together."
- "Creating too many Liquid Glass effect containers and applying too many effects to views outside of containers can degrade performance. Limit the use of Liquid Glass effects onscreen at the same time."
- `glassEffectID` and `glassEffectTransition` "only affect their content during view hierarchy transitions or animations."

From the WWDC26 SwiftUI Group Lab (https://developer.apple.com/videos/play/wwdc2026/8120): don't put glass in the content area, only on controls floating over content. Use `.buttonStyle(.glass)` or `.glassProminent` rather than raw `.glassEffect()` on a Button, and pair it with `buttonBorderShape`. Toolbar and nav-bar buttons get glass automatically. `sharedBackgroundVisibility(.hidden)` drops the shared toolbar glass (for example, behind an avatar). **Correction:** this is a `ToolbarContent` modifier (apply it to a `ToolbarItem`, not a View) and it is **iOS 26.0+**, not iOS 27: `func sharedBackgroundVisibility(_ visibility: Visibility) -> some ToolbarContent`. Source: https://developer.apple.com/documentation/swiftui/toolbarcontent/sharedbackgroundvisibility(_:) **For Sanctum:** the photo grid itself must never be glass. Glass is only for the floating toolbar, selection bar and studio controls.

UIKit equivalents (iOS 26): `UIGlassEffect`, `UIScrollEdgeEffect`, `UIButton.Configuration.glass()` and `.prominentGlass()`, `UIBackgroundExtensionView`. Source: https://developer.apple.com/documentation/updates/uikit

### Fallback sketch (iOS 18 to 25)
```swift
// sketch
extension View {
    @ViewBuilder func sanctumGlass<S: Shape>(in shape: S, tint: Color? = nil, interactive: Bool = false) -> some View {
        if #available(iOS 26.0, *) {
            self.glassEffect(.regular.tint(tint).interactive(interactive), in: shape)
        } else {
            self.background(.ultraThinMaterial, in: shape)          // iOS 15+ material
                .overlay(shape.stroke(.white.opacity(0.15), lineWidth: 0.5))
        }
    }
    @ViewBuilder func sanctumGlassButton(prominent: Bool = false) -> some View {
        if #available(iOS 26.0, *) {
            if prominent { self.buttonStyle(.glassProminent) } else { self.buttonStyle(.glass) }
        } else {
            if prominent { self.buttonStyle(.borderedProminent) } else { self.buttonStyle(.bordered) }
        }
    }
}
// GlassEffectContainer fallback: on <26 just render the content (no morphing).
```

---

## 2. Tabs: minimize behavior, search role, bottom accessory

| API | Availability | Notes / source |
|---|---|---|
| `tabBarMinimizeBehavior(_:)` | iOS 26.0+ (docs list all platforms 26.0+) | https://developer.apple.com/documentation/swiftui/view/tabbarminimizebehavior(_:) |
| `TabBarMinimizeBehavior` | `.automatic`, `.never`, `.onScrollDown`, `.onScrollUp` | https://developer.apple.com/documentation/swiftui/tabbarminimizebehavior. Doc example: `TabView { … }.tabBarMinimizeBehavior(.onScrollDown)`. Whether it has a visible effect on iPad: **UNVERIFIED**. |
| `TabRole.search` | **iOS 18.0+** | `static var search: TabRole`. https://developer.apple.com/documentation/swiftui/tabrole/search |
| `Tab(value:role:content:)` | iOS 18.0+, "Creates a new tab with a label inferred from the role." | https://developer.apple.com/documentation/swiftui/tab/init(value:role:content:) |
| `tabViewSearchActivation(_:)` | iOS 26.0+ | `func tabViewSearchActivation(_ activation: TabSearchActivation) -> some View`. `TabSearchActivation` members: `.automatic`, `.searchTabSelection`. Example uses `Tab(role: .search) { NavigationStack { … } }` + `.searchable(text:)` + `.tabViewSearchActivation(.searchTabSelection)`. "By default, search is only activated and deactivated by the user." https://developer.apple.com/documentation/swiftui/view/tabviewsearchactivation(_:) |
| `tabViewBottomAccessory(content:)` / `(isEnabled:content:)` | `(content:)` is **iOS 26.0+**; `(isEnabled:content:)` is **iOS 26.1+** (verified; gate it with `#available(iOS 26.1, *)`) | On iPhone the accessory sits above a normal tab bar and inline when the bar is collapsed. Read `EnvironmentValues.tabViewBottomAccessoryPlacement` (iOS 26.0+, type `TabViewBottomAccessoryPlacement?`) to adapt. https://developer.apple.com/documentation/swiftui/view/tabviewbottomaccessory(content:). **Sanctum use:** import-progress pill or "Generating…" status. |

```swift
// sketch: Library | Albums | Studio | (search)
TabView(selection: $tab) {
    Tab("Library", systemImage: "photo.on.rectangle", value: .library) { LibraryView() }
    Tab("Albums",  systemImage: "square.stack",        value: .albums)  { AlbumsView() }
    Tab("Studio",  systemImage: "sparkles",            value: .studio)  { StudioView() }
    Tab(value: .search, role: .search) { NavigationStack { SearchView() } }   // iOS 18+
}
.searchable(text: $query)
.modifier(TabMinimizeIfAvailable())   // wraps .tabBarMinimizeBehavior(.onScrollDown) in #available(iOS 26)
```

---

## 3. Zoom navigation transition (grid to full-screen photo)

| API | Availability | Source |
|---|---|---|
| `navigationTransition(_:)` | **iOS 18.0+** | https://developer.apple.com/documentation/swiftui/view/navigationtransition(_:) |
| `matchedTransitionSource(id:in:)` | **iOS 18.0+**; `func matchedTransitionSource(id: some Hashable, in namespace: Namespace.ID) -> some View` | https://developer.apple.com/documentation/swiftui/view/matchedtransitionsource(id:in:) |
| `.zoom(sourceID:in:)` | Available when `Self` is `ZoomNavigationTransition` (iOS 18, per the UIKit/SwiftUI updates page) | https://developer.apple.com/documentation/swiftui/navigationtransition/zoom(sourceid:in:) |

Apple's doc example:
```swift
NavigationLink {
    DetailView().navigationTransition(.zoom(sourceID: "world", in: namespace))
} label: {
    Image(systemName: "globe").matchedTransitionSource(id: "world", in: namespace)
}
```
- The transition is "continuously interactive": the user can grab, drag or reverse it. It works on iPhone and iPad. Source: https://developer.apple.com/documentation/uikit/enhancing-your-app-with-fluid-transitions
- Use a **stable identifier** (the asset UUID) and not an index path, because the transition runs both ways. When the user swipes to another photo in the viewer, the zoom-back target changes. Keep the paged viewer's current ID in sync with the grid and scroll the grid to it with `ScrollPosition.scrollTo(id:)` before dismissing. Source: same page.
- It works with `.fullScreenCover`/`.sheet` as well as push (iOS 18). For a vault viewer, prefer a push inside `NavigationStack`.
- iOS 27 adds a crossfade transition and `AnyNavigationTransition` for switching transitions at runtime. **Verified names (iOS 27.0+):** `NavigationTransition.crossFade` (`static var crossFade: CrossFadeNavigationTransition`) and `struct AnyNavigationTransition` with `init(_:)`. Sources: https://developer.apple.com/documentation/swiftui/navigationtransition/crossfade, https://developer.apple.com/documentation/swiftui/anynavigationtransition. Gate both with `#available(iOS 27, *)`.
- UIKit equivalent: `vc.preferredTransition = .zoom { _ in thumbnail(for: id) }` (iOS 18).

---

## 4. Scroll APIs

| API | Availability | Declaration / notes | Source |
|---|---|---|---|
| `ScrollPosition` | iOS 18.0+ | `struct ScrollPosition`. Methods: `scrollTo(edge:)`, `scrollTo(id:anchor:)`, `scrollTo(point:)`, `scrollTo(x:)`, `scrollTo(y:)`, `scrollTo(x:y:)`, `viewID(type:)`. Init: `init(idType:edge:)`, … | https://developer.apple.com/documentation/swiftui/scrollposition |
| `scrollPosition(_:anchor:)` | iOS 18.0+ | binds a `ScrollPosition` to a scroll view | https://developer.apple.com/documentation/swiftui/view/scrollposition(_:anchor:) |
| `onScrollGeometryChange(for:of:action:)` | iOS 18.0+ | `func onScrollGeometryChange<T: Equatable>(for type: T.Type, of transform: @escaping (ScrollGeometry) -> T, action: @escaping (T, T) -> Void) -> some View` | https://developer.apple.com/documentation/swiftui/view/onscrollgeometrychange(for:of:action:) |

Uses in Sanctum:
- **Scrubber or date-indicator overlay:** derive a coarse value (current month bucket) in the transform so `action` fires rarely. Return small `Equatable` values, not the whole geometry.
- **Jump-to-today / scroll-to-top:** `position.scrollTo(edge: .bottom)` (Photos-style newest-at-bottom).
- **Keep position across a column change:** read `position.viewID(type: UUID.self)` before the change, then call `scrollTo(id:anchor:)` after.
- WWDC26 lab: treat raw content offset in lazy stacks as an estimate ("only estimated from off-screen view heights"). Trigger UI off the visible view IDs instead. Source: https://developer.apple.com/videos/play/wwdc2026/8006

---

## 5. A grid for 10k+ thumbnails: LazyVGrid vs UICollectionView

**What the primary sources say:**
- `LazyVGrid` (iOS 14+) creates items "only as needed". Source: https://developer.apple.com/documentation/swiftui/lazyvgrid
- WWDC26 "Dive into lazy stacks and scrolling with SwiftUI" (https://developer.apple.com/videos/play/wwdc2026/321/):
  - Lazy stacks estimate the size of off-screen content.
  - They **prefetch**, doing partial render work before a view scrolls on screen. "Don't delay lazy stack subview set-up to onAppear."
  - Subviews are kept briefly after scrolling off screen and then removed, so state that must survive belongs in model objects.
  - "Don't filter data with conditional view content in leaf views. Set up views in init rather than onAppear."
  - Scroll-to-ID is fastest when each `ForEach` element resolves to exactly one subview.
  - Avoid scroll transitions that push views outside their original frame.
- WWDC26 SwiftUI Group Lab (https://developer.apple.com/videos/play/wwdc2026/8006), Q at 24:00, "Are lazy stacks and grids enough … or should you drop down to a hosted UICollectionView?": Apple says you "generally don't need to reach for a hosted UICollectionView". Prefetching evaluates upcoming cells in spare frame time. Reconfiguring state in `onAppear` can change the cell size and throw away the prefetched work.
- `UICollectionView` has cell prefetching on by default and supports interactive layout transitions (`setCollectionViewLayout(_:animated:completion:)`, `startInteractiveTransition(to:completion:)`). That is exactly the API for a Photos-style **continuous** pinch between column counts. Source: https://developer.apple.com/documentation/uikit/uicollectionview
- iOS 26 UIKit: compositional layout section providers take part in automatic observation tracking. Source: https://developer.apple.com/documentation/updates/uikit
- `PHCachingImageManager` is "optimized for batch preloading large numbers of assets". Use `startCachingImages(for:targetSize:contentMode:options:)` with the same parameters as later `requestImage` calls. Source: https://developer.apple.com/documentation/photos/phcachingimagemanager. It applies only to import from the photo library. Vault thumbnails are our own encrypted files, so we need our own cache.

**Recommendation:**
1. Build the grid as `ScrollView { LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 1), count: n), spacing: 1) { ForEach(ids, id: \.self) { ThumbCell(id: $0) } } }`.
   - Each cell has a fixed square frame (`.aspectRatio(1, contentMode: .fit)` + overlay + `.clipped()`).
   - IDs are stable UUIDs and there is exactly one view per element, with no `if` in the `ForEach`.
2. Thumbnail pipeline outside SwiftUI:
   - Pre-render 2 encrypted thumbnail sizes at import (about 256 px and 512 px), decrypted into an `NSCache<NSUUID, UIImage>`.
   - Decode with ImageIO downsampling (`CGImageSourceCreateThumbnailAtIndex`) on a background actor.
   - Kick off the load from the cell's `init` or `.task(id:)`, never `onAppear` state mutation that changes size.
3. **Escape hatch:** keep the grid behind a `PhotoGridView` protocol boundary. If on-device Instruments shows hitches at 20k+ items, swap in a `UIViewControllerRepresentable` wrapping `UICollectionView`, which gives us interactive layout transitions for a truly continuous pinch. Apple's position: profile first. "Never profile your code using the iOS simulator." Source: https://developer.apple.com/documentation/swiftui/creating-performant-scrollable-stacks
4. Hard numbers comparing LazyVGrid and UICollectionView at 10k items: none published by Apple. **UNVERIFIED** either way. Measure on device.

### Pinch to change grid columns
- `MagnifyGesture` is **iOS 17.0+**. Source: https://developer.apple.com/documentation/swiftui/magnifygesture
- Pattern (sketch, not from Apple):
  - During the gesture, apply `.scaleEffect(liveScale, anchor: pinchAnchor)` to the grid as cheap visual feedback.
  - On `.onEnded`, map the cumulative magnification to a discrete column step. Use steps like 1/3/5/7/9/13, or iPad 4/6/8/12/16.
  - Clamp the result, record the visible anchor ID, `withAnimation(.snappy) { columns = new }`, then `scrollTo(id:anchor:)` the anchor.
  - Fire `.sensoryFeedback(.selection, trigger: columns)`.
- Whether `LazyVGrid` animates a column-count change smoothly on 10k items with no frame drops: **UNVERIFIED**, needs device profiling. UICollectionView's `startInteractiveTransition` is the documented way to get a gesture-driven layout morph.

---

## 6. Image Playground (Apple, on-device)

| API | Availability | Notes / source |
|---|---|---|
| Framework `ImagePlayground` | iOS 18.1+, iPadOS 18.1+, Mac Catalyst 18.1+, macOS 15.1+, visionOS 2.4+ | https://developer.apple.com/documentation/imageplayground |
| `EnvironmentValues.supportsImagePlayground` | iOS 18.1+ | `true` only when the device and system "meet the hardware requirements or the necessary environment (for example runs in a supported language)". https://developer.apple.com/documentation/swiftui/environmentvalues/supportsimageplayground |
| `imagePlaygroundSheet(isPresented:concepts:sourceImage:onCompletion:onCancellation:)` | iOS 18.1+ (framework level) | `@MainActor func imagePlaygroundSheet(isPresented: Binding<Bool>, concepts: [ImagePlaygroundConcept] = [], sourceImage: Image? = nil, onCompletion: @escaping (URL) -> Void, onCancellation: (() -> Void)? = nil) -> some View`. https://developer.apple.com/documentation/swiftui/view/imageplaygroundsheet(ispresented:concepts:sourceimage:oncompletion:oncancellation:) |
| Other overloads | `concept: String`, `sourceImageURL: URL`, and `onAdaptiveImageGlyphCreation:` (Genmoji) variants. The `concept:` and `sourceImageURL:` variants are iOS 18.1+ (verified). The exact Genmoji closure type and availability were not re-checked: **UNVERIFIED**. | listed on the imagePlaygroundGenerationStyle page |
| `imagePlaygroundGenerationStyle(_:in:)` | `func imagePlaygroundGenerationStyle(_ style: ImagePlaygroundStyle, in allowedStyles: [ImagePlaygroundStyle] = ImagePlaygroundStyle.all) -> some View`. **iOS 18.4+** (verified), so it needs its own `#available(iOS 18.4, *)` gate on top of the 18.1 gate. | https://developer.apple.com/documentation/swiftui/view/imageplaygroundgenerationstyle(_:in:) |
| `imagePlaygroundOptions(_:)` | **iOS 26.4+** (verified). `func imagePlaygroundOptions(_ options: ImagePlaygroundOptions = ImagePlaygroundOptions()) -> some View`. The fields of `ImagePlaygroundOptions` were not checked. | https://developer.apple.com/documentation/swiftui/view/imageplaygroundoptions(_:) |
| `ImagePlaygroundConcept` | iOS 18.1+; `.text(String)`, `.extracted(from:title:)`, `.drawing(PKDrawing)`, `.image(CGImage)`, `.image(URL) -> ImagePlaygroundConcept?` | https://developer.apple.com/documentation/imageplayground/imageplaygroundconcept |
| `ImagePlaygroundViewController` | iOS 18.1+; `class var isAvailable: Bool`; results arrive via `delegate` | https://developer.apple.com/documentation/imageplayground/imageplaygroundviewcontroller |
| `ImageCreator` (programmatic) | **iOS 18.4 to 27.0, Deprecated.** "Use ImagePlaygroundViewController or imagePlaygroundSheet." | https://developer.apple.com/documentation/imageplayground/imagecreator |

Key behavior:
- The completion URL points to a **temporary file inside the app container**. "Move the file to a new location if you intend to keep it after the dismissal of the sheet." The sheet auto-dismisses after either block runs.
- **For Sanctum:** in `onCompletion`, immediately read the bytes, encrypt them into the vault, then delete the temp file. Never leave plaintext on disk.
- Pass the selected vault photo as `sourceImage: Image(uiImage:)`, or via `sourceImageURL` only if we decrypt to a temp file and wipe it afterwards. Prefer `Image`.

```swift
// sketch
@Environment(\.supportsImagePlayground) private var supportsIP
Button("Reimagine with Apple") { showIP = true }
    .disabled(!supportsIP)                 // hide on unsupported devices / regions
    .imagePlaygroundSheet(isPresented: $showIP,
                          concepts: [.text(prompt)],
                          sourceImage: selected.map { Image(uiImage: $0) }) { url in
        Task { try await vault.importAndShred(tempURL: url, origin: .imagePlayground) }
    }
```
- Wrap in `if #available(iOS 18.1, *)` because the deployment target is iOS 18.0. Add `#available(iOS 18.4, *)` for `imagePlaygroundGenerationStyle` and `#available(iOS 26.4, *)` for `imagePlaygroundOptions`.
- Exact device list (Apple Intelligence-capable iPhone 15 Pro and later): **UNVERIFIED from developer.apple.com**. Rely on the environment flag.

---

## 7. Haptics: `sensoryFeedback`

- `sensoryFeedback(_:trigger:)`: "Plays the specified feedback when the provided trigger value changes." **iOS 17.0+**. Source: https://developer.apple.com/documentation/swiftui/view/sensoryfeedback(_:trigger:)
- `SensoryFeedback` members include `.start`, `.stop`, `.alignment`, `.increase`, `.levelChange`, `.success`, `.impact(weight:intensity:)` and `.impact(flexibility:intensity:)`, with `Weight` and `Flexibility` types. `.selection`, `.decrease`, `.warning`, `.error` and `.pathComplete` are also listed (verified). Signatures: `impact(weight: SensoryFeedback.Weight = .medium, intensity: Double = 1.0)` and `impact(flexibility: SensoryFeedback.Flexibility, intensity: Double = 1.0)`, so `.impact(weight: .medium)` and `.impact(flexibility: .soft)` compile as written. Source: https://developer.apple.com/documentation/swiftui/sensoryfeedback
- Sanctum mapping:

| Event | Feedback |
|---|---|
| Grid column step | `.selection` |
| Unlock | `.success` |
| Wrong PIN | `.error` |
| Import complete | `.success` |
| "Delete originals" confirm | `.impact(weight: .medium)` |
| Long-press to multi-select | `.impact(flexibility: .soft)` |
| Generation start/finish | `.start` / `.stop` |

---

## 8. Mesh gradients

- `MeshGradient` is **iOS 18.0+**: "A two-dimensional gradient defined by a 2D grid of positioned colors." Source: https://developer.apple.com/documentation/swiftui/meshgradient
- Init: `init(width: Int, height: Int, points: [SIMD2<Float>], colors: [Color], background: Color = .clear, smoothsColors: Bool = true, colorSpace: Gradient.ColorSpace = .device)`. Source: https://developer.apple.com/documentation/swiftui/meshgradient/init(width:height:points:colors:background:smoothscolors:colorspace:)
- Uses:
  - A slow-breathing 3x3 mesh behind the lock screen. Animate interior points with `TimelineView(.animation)` and keep the corners fixed.
  - A Studio "generating" shimmer.
  - Album cover placeholders seeded from a photo's dominant colors.
- Keep the mesh off the scrolling grid to save GPU budget for thumbnails.

---

## 9. Xcode / SDK versions

From https://developer.apple.com/xcode/system-requirements/ (fetched 2026-12-21):

| Xcode | Runs on macOS | iOS SDK | Deploy targets | Swift |
|---|---|---|---|---|
| **27.3** (latest listed) | Tahoe 26.6+ | iOS 27.3 | iOS 15–27 | 6.4 |
| 27.2 | Tahoe 26.6+ | iOS 27.2 | iOS 15–27 | 6.4 |
| 27.1 | Tahoe 26.6+ | iOS 27.1 | iOS 15–27 | 6.4 |
| 27.0 | Tahoe 26.6+ | iOS 27 | iOS 15–27 | 6.4 |
| **26.6** | Tahoe 26.2–26.x | iOS 26.5 | iOS 15–26.5 | 6.3 |
| 26.5 | Tahoe 26.2–26.x | iOS 26.5 | | 6.3 |
| 26.4.1 | Tahoe 26.2–26.x | iOS 26.4 | | 6.3 |
| 26.3 | Sequoia 15.6–Tahoe 26.x | iOS 26.2 | | 6.2.3 |
| 26.2 | Sequoia 15.6–Tahoe 26.x | iOS 26.2 | | 6.2.3 |
| 26.0 | Sequoia 15.6+ | iOS 26 | | 6.2 |

- The Xcode 27.x rows list "Device Support: iOS 17 or later", so on-device debugging needs iOS 17 or later. The deploy target can still go down to iOS 15.
- **The iOS 26 SDK first shipped in Xcode 26.0**: "Xcode 26 includes Swift 6.2 and SDKs for iOS 26 … requires a Mac running macOS Sequoia 15.6 or later." Source: https://developer.apple.com/documentation/Xcode-Release-Notes/xcode-26-release-notes
- **Xcode 26.4 and later need macOS Tahoe 26.2+.** That is why the macOS 15 runner stops at 26.3. Source: https://developer.apple.com/documentation/xcode-release-notes/xcode-26_5-release-notes
- App Store Connect has accepted Xcode 26 uploads since 2025-09-15. Source: https://developer.apple.com/help/app-store-connect/release-notes
- Release dates from third-party pages (**UNVERIFIED vs Apple**):

| Xcode | Release date |
|---|---|
| 26.6 | 2026-06-25 |
| 27.0 | 2026-09-14 |
| 27.1 | 2026-10-15 |
| 27.2 | 2026-10-29 |

---

## 10. GitHub Actions macOS runners (as of image builds 2026-12-07 to 2026-12-16)

Source: https://github.com/actions/runner-images (README label table) and the per-image readmes under `images/macos/` (fetched raw from the main branch on 2026-12-21).

| YAML label | Arch / OS | Xcode installed | Default (`/Applications/Xcode.app`) | iOS SDKs / simulators |
|---|---|---|---|---|
| `macos-26`, **`macos-latest`**, `macos-26-xlarge` | arm64, macOS 26.7.3 (image 20261207.0551.1) | 26.0.1, 26.1.1, 26.2, 26.3, 26.4.1, 26.5, **26.6** | **26.6 (17F113)** | iOS SDK 26.0/26.1/26.2/26.4/26.5. Simulators: iOS 26.2/26.4/26.5 (iPhone 17, 17 Pro, 17 Pro Max, 17e, Air, iPads) |
| `macos-26-intel`, `macos-26-large`, `macos-latest-large` | x64, macOS 26.7.3 (image 20261208.0923.1) | same 26.0.1–26.6 | 26.6 | same |
| `macos-15`, `macos-15-xlarge` | arm64, macOS 15.8.3 (image 20261207.0585.1) | 16.0, 16.1, 16.2, 16.3, **16.4**, 26.0.1, 26.1.1, 26.2, 26.3 | **16.4 (16F6)**, so you must `xcode-select` 26.x | iOS 18.x SDKs + 26.0–26.2 |
| `macos-15-intel`, `macos-15-large` | x64, macOS 15.8.3 | same as macos-15 arm64 | 16.4 | |
| **`xcode-27`**, `xcode-27-xlarge` | arm64, macOS 27.0.1 (image 20261216.0451.1) | 27.0 (27A266a), **27.1 (default, 27A9275)**, 27.2 (27B52), 27.3 RC (27C47) | 27.1 | iOS SDK 27.0–27.3. Simulators include iPhone 17/17e/18 Pro/18 Pro Max/Air/"iPhone Duo" |

Announcements on the readmes:
- "Xcode 27 is now generally available" (issue #15397).
- "The macOS 15 Sequoia based runner images will begin deprecation on August 2 and will be fully unsupported by November 29, 2027" (issue #15456).
- macOS 14 arm64 was retired from GitHub Actions on November 2 (2026).
- The image policy says "only one major version of Xcode will be supported per macOS version", which is why Xcode 27 has its own `xcode-27` image rather than living on `macos-26`.

**CI recommendation for Sanctum:**
```yaml
# sketch
runs-on: macos-26            # arm64, Xcode 26.6 default, iOS 26.5 SDK + iOS 26.x simulators
steps:
  - run: sudo xcode-select -s /Applications/Xcode_26.6.app
  - run: xcodebuild -scheme Sanctum -destination 'platform=iOS Simulator,name=iPhone 17 Pro,OS=26.5' build test
# Optional second job on `xcode-27` (Xcode 27.1/27.2) to catch iOS 27 deprecations (e.g. ImageCreator) early.
```
- Pin the Xcode path explicitly. Defaults move when images update.
- Simulator names and OS versions above come from the image readmes. Re-check `xcrun simctl list` in CI if a destination fails.

---

## 11. Availability cheat-sheet

| Feature | Min iOS | Fallback on iOS 18 |
|---|---|---|
| `glassEffect`, `GlassEffectContainer`, `glassEffectID/Union/Transition` | 26.0 | `.ultraThinMaterial` + hairline stroke; no morph |
| `.buttonStyle(.glass)` / `.glassProminent` | 26.0 | `.bordered` / `.borderedProminent` |
| `tabBarMinimizeBehavior` | 26.0 | none (bar stays) |
| `tabViewSearchActivation`, `tabViewBottomAccessory(content:)` | 26.0 | custom overlay pill above the tab bar |
| `tabViewBottomAccessory(isEnabled:content:)` | **26.1** | use `(content:)` with a conditional body, or the overlay pill |
| `sharedBackgroundVisibility(_:)` (ToolbarContent) | 26.0 | none |
| `scrollEdgeEffectStyle` | 26.0 | none |
| `backgroundExtensionEffect` | 26.0 | none |
| `Tab(role: .search)`, `Tab(value:role:)` | 18.0 | n/a (at deployment target) |
| `navigationTransition(.zoom)`, `matchedTransitionSource` | 18.0 | n/a |
| `ScrollPosition`, `scrollPosition(_:)`, `onScrollGeometryChange` | 18.0 | n/a |
| `MeshGradient` | 18.0 | n/a |
| `imagePlaygroundSheet`, `supportsImagePlayground`, `ImagePlaygroundViewController` | 18.1 | hide the feature |
| `imagePlaygroundGenerationStyle(_:in:)` | **18.4** | omit (system default style) |
| `imagePlaygroundOptions(_:)` | **26.4** | omit |
| `NavigationTransition.crossFade`, `AnyNavigationTransition` | **27.0** | `.automatic` / `.zoom` |
| `ImageCreator` | 18.4, **deprecated in 27.0** | do not adopt |
| `MagnifyGesture`, `sensoryFeedback` | 17.0 | n/a |
| `LazyVGrid` | 14.0 | n/a |

---

## 12. UNVERIFIED items to confirm at implementation time
1. ~~Availability of `backgroundExtensionEffect()`, `tabViewBottomAccessory`, `imagePlaygroundGenerationStyle`, `imagePlaygroundOptions`~~. Resolved in the Verification section below.
2. ~~Names of the iOS 27 navigation-transition additions~~. Resolved: `NavigationTransition.crossFade` and `AnyNavigationTransition` (iOS 27.0).
3. Whether `tabBarMinimizeBehavior` has any effect on iPad.
4. Performance of `LazyVGrid` column-count animation with 10k+ items. No primary-source numbers. Profile on device.
5. The Image Playground device and region matrix. Gate on `supportsImagePlayground` at runtime.
6. Xcode 26.6 / 27.x release dates (third-party sources).

---

## Verification

Re-checked 2026-12-21 by a second pass. Method: Apple's DocC JSON for each symbol (`https://developer.apple.com/tutorials/data/documentation/<path>.json`, the data behind the `developer.apple.com/documentation/<path>` pages), which carries the exact declaration and the per-platform `introducedAt` / `deprecatedAt` values. Plus the live Apple pages for the App Store and Xcode tables, and the raw runner-images readmes on GitHub `main`.

### Corrected (these would have broken code or gating)
| # | Original claim | What the primary source says | Source |
|---|---|---|---|
| 1 | "iOS 27 adds `sharedBackgroundVisibility(.hidden)`" (implied a View modifier) | **iOS 26.0+**, and it is a **`ToolbarContent`** modifier: `func sharedBackgroundVisibility(_ visibility: Visibility) -> some ToolbarContent`. Apply it to a `ToolbarItem`. | https://developer.apple.com/documentation/swiftui/toolbarcontent/sharedbackgroundvisibility(_:) |
| 2 | `tabViewBottomAccessory(content:)` / `(isEnabled:content:)` both "iOS 26, UNVERIFIED" | `(content:)` is iOS 26.0. **`(isEnabled:content:)` is iOS 26.1.** Behind an `iOS 26` check alone it fails to compile against the 26.0 availability. | https://developer.apple.com/documentation/swiftui/view/tabviewbottomaccessory(isenabled:content:) |
| 3 | `imagePlaygroundGenerationStyle(_:in:)` availability UNVERIFIED (implied 18.1 with the framework) | **iOS 18.4+**. Needs its own gate. | https://developer.apple.com/documentation/swiftui/view/imageplaygroundgenerationstyle(_:in:) |
| 4 | `imagePlaygroundOptions(_:)` "exists, details UNVERIFIED" | **iOS 26.4+**. `func imagePlaygroundOptions(_ options: ImagePlaygroundOptions = ImagePlaygroundOptions()) -> some View` | https://developer.apple.com/documentation/swiftui/view/imageplaygroundoptions(_:) |
| 5 | `GlassEffectContainer.init(spacing: CGFloat?, content:)` (no default shown) | `init(spacing: CGFloat? = nil, content:)`, so `GlassEffectContainer { … }` with no spacing argument is valid. | https://developer.apple.com/documentation/swiftui/glasseffectcontainer/init(spacing:content:) |
| 6 | iOS 27 crossfade / `AnyNavigationTransition` "names UNVERIFIED" | Confirmed, both **iOS 27.0**: `NavigationTransition.crossFade` (type `CrossFadeNavigationTransition`) and `struct AnyNavigationTransition` with `init(_:)`. | https://developer.apple.com/documentation/swiftui/navigationtransition/crossfade, https://developer.apple.com/documentation/swiftui/anynavigationtransition |
| 7 | `backgroundExtensionEffect()` availability "assumed iOS 26" | Confirmed **iOS 26.0** (`@MainActor`). | https://developer.apple.com/documentation/swiftui/view/backgroundextensioneffect() |
| 8 | `.selection/.decrease/.warning/.error` "UNVERIFIED" | All listed on `SensoryFeedback` (iOS 17.0), plus `.pathComplete`. `impact(weight:)` defaults to `.medium`, intensity `1.0`. | https://developer.apple.com/documentation/swiftui/sensoryfeedback |
| 9 | `GlassEffectTransition` listed as `.matchedGeometry` / `.materialize` only | Also has `.identity`. | https://developer.apple.com/documentation/swiftui/glasseffecttransition |

### Confirmed as written
- `glassEffect(_ glass: Glass = .regular, in shape: some Shape = DefaultGlassEffectShape())`, iOS 26.0. `Glass`: `.regular`, `.clear`, `.identity`, `tint(_ color: Color?)`, `interactive(_ isEnabled: Bool = true)`. `glassEffectID(_:(some Hashable & Sendable)?, in: Namespace.ID)` and `glassEffectUnion(id:namespace:)`, iOS 26.0. `DefaultGlassEffectShape` is "a capsule".
- `.buttonStyle(.glass)` (`GlassButtonStyle`), `.glassProminent` (`GlassProminentButtonStyle`), `.glass(_ glass: Glass)`: all iOS 26.0.
- `scrollEdgeEffectStyle(_ style: ScrollEdgeEffectStyle?, for edges: Edge.Set)`, iOS 26.0. Styles: `.automatic`, `.hard`, `.soft`.
- `TabBarMinimizeBehavior`: `.automatic`, `.never`, `.onScrollDown`, `.onScrollUp` (iOS 26.0). `tabViewSearchActivation(_:)` iOS 26.0, `TabSearchActivation`: `.automatic`, `.searchTabSelection`. `TabRole.search` and `Tab(value:role:content:)` are iOS 18.0.
- `navigationTransition(_:)`, `matchedTransitionSource(id:in:)` and `NavigationTransition.zoom(sourceID:in:) -> ZoomNavigationTransition`: all iOS 18.0.
- `ScrollPosition` (iOS 18.0): `scrollTo(edge:)`, `scrollTo(id:anchor:)`, `scrollTo(point:)`, `scrollTo(x:)`, `scrollTo(y:)`, `scrollTo(x:y:)`, `viewID(type:)`. `scrollPosition(_ position: Binding<ScrollPosition>, anchor: UnitPoint? = nil)`. `onScrollGeometryChange(for:of:action:)` declaration matches.
- `MeshGradient` iOS 18.0, and the `init(width:height:points:colors:background:smoothsColors:colorSpace:)` declaration matches exactly.
- `imagePlaygroundSheet(isPresented:concepts:sourceImage:onCompletion:onCancellation:)` declaration matches (iOS 18.1). Framework platforms: iOS 18.1, macOS 15.1, visionOS 2.4. `ImageCreator` is iOS 18.4, deprecated in 27.0, with the message "Use ImagePlaygroundViewController or imagePlaygroundSheet." `ImagePlaygroundViewController.isAvailable` and `EnvironmentValues.supportsImagePlayground` are iOS 18.1.
- `MagnifyGesture` and `sensoryFeedback(_:trigger:)` are iOS 17.0. `buttonBorderShape(_:)` is iOS 15.0.
- App Store rules (https://developer.apple.com/news/upcoming-requirements/): Xcode 26+ / iOS 26 SDK since April 28, 2026; target iOS 13+ since September 9, 2026.
- Xcode table (https://developer.apple.com/xcode/system-requirements/): 27.0–27.3 need Tahoe 26.6+, deploy to iOS 15–27, device support iOS 17+, Swift 6.4. 26.6 needs Tahoe 26.2–26.x, iOS 26.5 SDK, Swift 6.3.
- Runner images (raw readmes, `main`): `macos-latest` = `macos-26` arm64, image 20261207.0551.1, default Xcode 26.6 (17F113). The iOS 26.5 simulator includes iPhone 17 Pro, so the CI destination `name=iPhone 17 Pro,OS=26.5` is valid. `xcode-27` arm64, image 20261216.0451.1, default 27.1 (27A9275), with 27.3 RC at `/Applications/Xcode_27.3_Release_Candidate.app`. `macos-15` arm64 default 16.4 (16F6), newest 26.3. The one-major-Xcode-per-macOS policy is in the README.

### Still UNVERIFIED after this pass
- The Genmoji `onAdaptiveImageGlyphCreation:` overloads exist, but their exact closure type and availability were not re-checked.
- Fields of `ImagePlaygroundOptions`.
- WWDC26 lab paraphrases (glass-in-content guidance, lazy-stack prefetch quotes): these are videos, not re-watched.
- `tabBarMinimizeBehavior` on iPad, LazyVGrid at 10k+ items, the Image Playground device matrix, and the Xcode release dates (unchanged from §12).
