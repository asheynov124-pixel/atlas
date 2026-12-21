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

    private func dismissSheet(_ app: XCUIApplication, closeID: String? = nil) {
        if let closeID, tap(app, closeID, fallbackLabel: "Close", timeout: 3) { return }
        app.swipeDown(velocity: .fast)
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
            }
            tap(app, "viewer.close", fallbackLabel: "Close", timeout: 4)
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

        openTab(app, id: "tab.library", label: "Library")
        if tap(app, "library.settings", fallbackLabel: "Settings", timeout: 5) {
            _ = element(app, "settings.view").waitForExistence(timeout: 6)
            sleep(1)
            snap(app, "10-settings")
            dismissSheet(app, closeID: "settings.close")
        }

        if tap(app, "library.import", fallbackLabel: "Import", timeout: 5) {
            sleep(3)
            snap(app, "11-import")
        }
    }
}
