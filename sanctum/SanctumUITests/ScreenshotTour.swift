import XCTest

final class ScreenshotTour: XCTestCase {
    func testTour() {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.staticTexts["bootstrap.title"].waitForExistence(timeout: 10))
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "00-bootstrap"
        shot.lifetime = .keepAlways
        add(shot)
    }
}
