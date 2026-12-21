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
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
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
        let byID = element(app, id)
        if byID.waitForExistence(timeout: 3), byID.isHittable { byID.tap(); return }
        let tabButton = app.tabBars.buttons[label].firstMatch
        if tabButton.waitForExistence(timeout: 3) { tabButton.tap(); return }
        let anyButton = app.buttons[label].firstMatch
        if anyButton.waitForExistence(timeout: 3) { anyButton.tap(); return }
        XCTFail("Could not open tab \(label)")
    }

    /// Closes the full-screen viewer and waits until the library is interactive again.
    private func closeViewer(_ app: XCUIApplication) {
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

    private func dismissSheet(_ app: XCUIApplication, closeID: String? = nil) {
        if let closeID, tap(app, closeID, fallbackLabel: "Close", timeout: 3) { return }
        app.swipeDown(velocity: .fast)
    }

    /// Swipes up (at most `maxSwipes` times) until the element is on screen. Fails with a clear message if not.
    @discardableResult
    private func scrollTo(_ app: XCUIApplication, _ id: String, maxSwipes: Int = 6) -> Bool {
        let el = element(app, id)
        for _ in 0..<maxSwipes {
            if el.exists, el.isHittable { return true }
            app.swipeUp()
        }
        if el.exists, el.isHittable { return true }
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
            snap(app, "04-viewer")
            if tap(app, "viewer.info", fallbackLabel: "Info", timeout: 3) {
                sleep(1)
                snap(app, "04b-viewer-info")
                app.swipeDown(velocity: .fast)
            }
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
            dismissSheet(app)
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
            if scrollTo(app, "settings.disguise") {
                // Mac Mirror sits a few sections lower; bring it on screen too if it isn't yet.
                let mirror = element(app, "settings.macMirror")
                if !(mirror.exists && mirror.isHittable) { app.swipeUp() }
            }
            if !element(app, "settings.macMirror").exists {
                XCTFail("Mac Mirror row (settings.macMirror) is missing from Settings")
            }
            sleep(1)
            snap(app, "24-settings-disguise")
            if scrollTo(app, "settings.macMirror", maxSwipes: 4), tap(app, "settings.macMirror", fallbackLabel: "Mac Mirror", timeout: 3) {
                if !element(app, "harbor.mirror.view").waitForExistence(timeout: 6) {
                    XCTFail("Mac Mirror (harbor.mirror.view) did not open from Settings")
                }
                sleep(1)
                snap(app, "25-mac-mirror")
                goBack(app)
            }
            dismissSheet(app, closeID: "settings.close")
        }
    }
}

