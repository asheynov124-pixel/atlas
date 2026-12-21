import XCTest

/// Walks the app in demo mode and attaches a screenshot of every major screen.
/// CI exports these attachments to the `sanctum-ci` branch as screenshots/<name>.png.
final class ScreenshotTour: XCTestCase {
    private let demoPIN = "1470"

    override func setUp() {
        continueAfterFailure = true
    }

    // MARK: Helpers

    private func launch(_ extra: [String] = []) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-SanctumDemo", "-SanctumStillMotion"] + extra
        app.launch()
        return app
    }

    private func snap(_ app: XCUIApplication, _ name: String) {
        // The simulator sometimes times out handing over a screenshot. That is a CI hiccup, not an app bug:
        // record it as an expected issue so one slow frame doesn't fail the tour.
        let options = XCTExpectedFailure.Options()
        options.isStrict = false
        options.issueMatcher = { $0.compactDescription.localizedCaseInsensitiveContains("screenshot") }
        XCTExpectFailure("Simulator screenshot hand-off can time out on CI", options: options) {
            let shot = XCTAttachment(screenshot: app.screenshot())
            shot.name = name
            shot.lifetime = .keepAlways
            add(shot)
        }
    }

    /// The part of the window a tap can safely land in: below the visible navigation bar (measured, since a
    /// sheet's bar sits lower than a full-screen one) and clear of the home indicator and floating bars.
    private func tappableBand(_ app: XCUIApplication) -> CGRect {
        let window = app.windows.firstMatch.frame
        var top = window.minY + 60 // status bar, when no navigation bar is showing
        let bar = app.navigationBars.firstMatch
        if bar.exists, !bar.frame.isEmpty, bar.frame.maxY < window.midY {
            top = max(top, bar.frame.maxY + 8)
        }
        let bottom = window.maxY - 90
        return CGRect(x: window.minX, y: top, width: window.width, height: max(0, bottom - top))
    }

    /// True when the element's centre (where a tap lands) is inside the tappable band. The centre, not the
    /// whole frame, so an element taller than the screen still counts.
    private func isOnScreen(_ app: XCUIApplication, _ el: XCUIElement) -> Bool {
        guard el.exists, el.isHittable, !el.frame.isEmpty else { return false }
        return tappableBand(app).contains(CGPoint(x: el.frame.midX, y: el.frame.midY))
    }

    /// Finds an element by accessibility identifier anywhere in the tree.
    private func element(_ app: XCUIApplication, _ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    @discardableResult
    private func tap(_ app: XCUIApplication, _ id: String, fallbackLabel: String? = nil, timeout: TimeInterval = 8) -> Bool {
        let el = element(app, id)
        if el.waitForExistence(timeout: timeout), el.isHittable {
            el.tap(); return true
        }
        if let label = fallbackLabel {
            let byLabel = app.buttons[label].firstMatch
            if byLabel.waitForExistence(timeout: 2) { byLabel.tap(); return true }
        }
        XCTFail("Could not tap \(id)")
        return false
    }

    private func enterPIN(_ app: XCUIApplication) {
        for digit in demoPIN {
            tap(app, "lock.key.\(digit)", fallbackLabel: String(digit), timeout: 4)
        }
    }

    private func openTab(_ app: XCUIApplication, id: String, label: String) {
        for attempt in 0..<3 {
            if attempt > 0 {
                // iOS 26 shrinks the tab bar to one button after a scroll down; scrolling back up restores it.
                app.swipeDown(velocity: .slow)
                sleep(1)
            }
            let byID = element(app, id)
            if byID.waitForExistence(timeout: 3), byID.isHittable { byID.tap(); return }
            let tabButton = app.tabBars.buttons[label].firstMatch
            if tabButton.exists, tabButton.isHittable { tabButton.tap(); return }
            // iOS 26 draws the Search tab (role: .search) as its own floating button, which may not sit under
            // tabBars. Accept a button with this label only in the bottom band where tabs live, so a same-named
            // control inside a sheet (the photo picker's "Collections" segment, at the top) is never tapped.
            let window = app.windows.firstMatch.frame
            let bottomBand = window.divided(atDistance: window.height * 0.15, from: .maxYEdge).slice
            let floating = app.buttons.matching(NSPredicate(format: "label == %@", label)).allElementsBoundByIndex
                .first { $0.isHittable && bottomBand.contains(CGPoint(x: $0.frame.midX, y: $0.frame.midY)) }
            if let floating { floating.tap(); return }
        }
        snap(app, "tab-missing-\(label.lowercased())")
        XCTFail("Could not open tab \(label)")
    }

    /// A single tap on the photo hides the viewer's buttons. If the tap that opened the viewer also reached it,
    /// the buttons start hidden: tap the middle of the photo once to bring them back.
    private func revealViewerChrome(_ app: XCUIApplication) {
        // Hidden chrome removes the buttons from the screen. A Close that exists but can't be tapped is covered
        // by something else (the Info sheet), and a tap in the middle would land on that, so leave it alone.
        let close = element(app, "viewer.close")
        if close.waitForExistence(timeout: 2) { return }
        app.windows.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        _ = close.waitForExistence(timeout: 3)
    }

    /// Closes the full-screen viewer and waits until the library is interactive again.
    private func closeViewer(_ app: XCUIApplication) {
        revealViewerChrome(app)
        for attempt in 0..<3 {
            if attempt == 0 {
                tap(app, "viewer.close", fallbackLabel: "Close", timeout: 4)
            } else {
                let close = element(app, "viewer.close")
                if close.exists { close.tap() } else { app.swipeDown(velocity: .fast) }
            }
            if element(app, "viewer.close").waitForNonExistence(timeout: 4) { return }
        }
        XCTFail("Viewer did not close")
    }

    /// Closes the Import sheet. Its system photo picker scrolls under a swipe in the middle of the screen, so
    /// try its Cancel/Close button, then drag down from the sheet's grabber, and confirm the sheet is gone.
    private func closeImport(_ app: XCUIApplication) {
        let sheet = element(app, "import.sheet")
        let window = app.windows.firstMatch
        for _ in 0..<3 {
            if !sheet.exists { return }
            for label in ["Cancel", "Close"] {
                let button = app.buttons[label].firstMatch
                if button.exists, button.isHittable { button.tap(); break }
            }
            if sheet.waitForNonExistence(timeout: 3) { return }
            window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.085))
                .press(forDuration: 0.1, thenDragTo: window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.97)))
            if sheet.waitForNonExistence(timeout: 3) { return }
        }
        snap(app, "import-still-open")
        XCTFail("Import sheet did not close")
    }

    private func dismissSheet(_ app: XCUIApplication, closeID: String? = nil) {
        if let closeID, tap(app, closeID, fallbackLabel: "Close", timeout: 3) { return }
        app.swipeDown(velocity: .fast)
    }

    /// Swipes up (at most `maxSwipes` times) until the element is on screen. Fails with a clear message if not.
    @discardableResult
    private func scrollTo(_ app: XCUIApplication, _ id: String, maxSwipes: Int = 6) -> Bool {
        let el = element(app, id)
        for _ in 0..<maxSwipes {
            if isOnScreen(app, el) { return true }
            // Swipe toward the element: down if it has gone above the band (overshot), up otherwise.
            if el.exists, !el.frame.isEmpty, el.frame.midY < tappableBand(app).minY {
                app.swipeDown(velocity: .slow)
            } else {
                app.swipeUp(velocity: .slow)
            }
        }
        if isOnScreen(app, el) { return true }
        XCTFail("Could not scroll to \(id)")
        return false
    }

    /// Pops a pushed screen with the navigation bar's back button.
    private func goBack(_ app: XCUIApplication) {
        let back = app.navigationBars.buttons.element(boundBy: 0)
        if back.waitForExistence(timeout: 3), back.isHittable { back.tap() } else { app.swipeRight() }
    }

    // MARK: Tours

    func test01_Onboarding() {
        let app = launch(["-SanctumDemoOnboarding"])
        _ = element(app, "onboarding.start").waitForExistence(timeout: 20)
        sleep(1)
        snap(app, "01-onboarding")
        if tap(app, "onboarding.start", fallbackLabel: "Begin", timeout: 4) {
            sleep(1)
            snap(app, "01b-onboarding-pin")
        }
    }

    func test02_LockAndLibrary() {
        let app = launch()
        let lockShown = element(app, "lock.screen").waitForExistence(timeout: 120)
        if !lockShown { snap(app, "02-lock-missing") }
        XCTAssertTrue(lockShown, "Lock screen did not appear")
        sleep(1)
        snap(app, "02-lock")
        enterPIN(app)
        XCTAssertTrue(element(app, "library.grid").waitForExistence(timeout: 30), "Library did not appear after PIN")
        sleep(3) // let thumbnails fade in
        snap(app, "03-library")

        app.swipeUp()
        sleep(1)
        snap(app, "03b-library-scrolled")
        app.swipeDown()

        if tap(app, "library.cell.0", timeout: 6) {
            _ = element(app, "viewer").waitForExistence(timeout: 8)
            sleep(2)
            revealViewerChrome(app)
            snap(app, "04-viewer")
            if tap(app, "viewer.info", fallbackLabel: "Info", timeout: 3) {
                sleep(1)
                snap(app, "04b-viewer-info")
                // Close Info with its Done button; a swipe in the middle can scroll the sheet instead.
                let done = app.buttons["Done"].firstMatch
                if done.waitForExistence(timeout: 2), done.isHittable { done.tap() } else { app.swipeDown(velocity: .fast) }
                if !done.waitForNonExistence(timeout: 4) { XCTFail("Info sheet did not close") }
            }
            revealViewerChrome(app)
            if tap(app, "viewer.edit", fallbackLabel: "Edit", timeout: 3) {
                _ = element(app, "editor.view").waitForExistence(timeout: 8)
                sleep(2)
                snap(app, "05-editor")
                tap(app, "editor.cancel", fallbackLabel: "Cancel", timeout: 3)
                // Let the editor's cover finish dismissing, or the close tap lands on nothing.
                _ = element(app, "editor.cancel").waitForNonExistence(timeout: 5)
                sleep(1)
            }
            closeViewer(app)
        }

        // Settings and Import first, from the Library tab: once Search is open the tab bar collapses.
        if tap(app, "library.settings", fallbackLabel: "Settings", timeout: 5) {
            _ = element(app, "settings.view").waitForExistence(timeout: 6)
            sleep(1)
            snap(app, "10-settings")
            dismissSheet(app, closeID: "settings.close")
        }
        if tap(app, "library.import", fallbackLabel: "Import", timeout: 5) {
            sleep(3)
            snap(app, "11-import")
            closeImport(app)
            sleep(1)
        }

        openTab(app, id: "tab.collections", label: "Collections")
        sleep(2)
        snap(app, "06-collections")

        openTab(app, id: "tab.studio", label: "Studio")
        sleep(2)
        snap(app, "07-studio")
        if tap(app, "studio.prompt", timeout: 4) {
            sleep(2)
            snap(app, "08-composer")
            dismissSheet(app, closeID: "studio.close")
        }

        openTab(app, id: "tab.search", label: "Search")
        sleep(2)
        snap(app, "09-search")

    }

    /// Integrated features: Multiverse, Clean Up, Disguise and Mac Mirror. Opens the demo vault already unlocked.
    func test03_Extras() {
        let app = launch(["-SanctumDemoUnlocked"])
        let libraryShown = element(app, "library.grid").waitForExistence(timeout: 120)
        if !libraryShown { snap(app, "20-library-missing") }
        XCTAssertTrue(libraryShown, "Library did not appear with -SanctumDemoUnlocked")

        // Studio with the Multiverse card, then Multiverse itself.
        openTab(app, id: "tab.studio", label: "Studio")
        sleep(2)
        if element(app, "studio.multiverse").waitForExistence(timeout: 6) {
            scrollTo(app, "studio.multiverse", maxSwipes: 3)
        } else {
            XCTFail("Multiverse card (studio.multiverse) is missing from Studio")
        }
        snap(app, "20-studio-multiverse")
        if tap(app, "studio.multiverse", fallbackLabel: "Multiverse", timeout: 4) {
            if !element(app, "multiverse.view").waitForExistence(timeout: 8) {
                XCTFail("Multiverse (multiverse.view) did not open from the Studio card")
            }
            sleep(2)
            snap(app, "21-multiverse")
            dismissSheet(app, closeID: "multiverse.close")
            sleep(1)
        }

        // Collections with the Clean Up card, then Clean Up.
        openTab(app, id: "tab.collections", label: "Collections")
        sleep(2)
        if !element(app, "collections.cleanup").waitForExistence(timeout: 6) {
            XCTFail("Clean Up card (collections.cleanup) is missing from Collections")
        }
        snap(app, "22-collections-cleanup")
        if tap(app, "collections.cleanup", fallbackLabel: "Clean Up", timeout: 4) {
            if !element(app, "cleanup.view").waitForExistence(timeout: 8) {
                XCTFail("Clean Up (cleanup.view) did not open from the Collections card")
            }
            sleep(3) // let the scan settle
            snap(app, "23-cleanup")
            goBack(app)
        }

        // Settings scrolled to the Disguise and Mac Mirror sections, then Mac Mirror.
        openTab(app, id: "tab.library", label: "Library")
        if tap(app, "library.settings", fallbackLabel: "Settings", timeout: 5) {
            _ = element(app, "settings.view").waitForExistence(timeout: 6)
            sleep(1)
            _ = scrollTo(app, "settings.disguise")
            sleep(1)
            snap(app, "24-settings-disguise")
            // Mac Mirror sits a few sections lower. Bring the row fully on screen, then tap its middle.
            if scrollTo(app, "settings.macMirror", maxSwipes: 6) {
                let row = element(app, "settings.macMirror")
                let opened = { self.element(app, "harbor.mirror.view").exists || app.navigationBars["Mac Mirror"].exists }
                for _ in 0..<2 where !opened() {
                    row.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
                    _ = element(app, "harbor.mirror.view").waitForExistence(timeout: 5)
                }
                if opened() {
                    sleep(1)
                    snap(app, "25-mac-mirror")
                    goBack(app)
                    _ = element(app, "settings.view").waitForExistence(timeout: 4)
                } else {
                    snap(app, "25-mac-mirror-missed")
                    XCTFail("Mac Mirror (harbor.mirror.view) did not open from Settings")
                }
            }
            dismissSheet(app, closeID: "settings.close")
        }
    }
}

