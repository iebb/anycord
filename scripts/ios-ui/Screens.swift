import XCTest

final class Screens: XCTestCase {
    func testOpenTelegramLogin() throws {
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: "chat.anycord.client")
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 15))
        let login = app.buttons["Log In"].firstMatch
        if login.waitForExistence(timeout: 5) && login.isHittable {
            login.tap()
        } else {
            let url = try XCTUnwrap(Bundle(for: Screens.self).url(forResource: "TapPoint", withExtension: "plist"))
            let point = try PropertyListDecoder().decode([String: Int].self, from: Data(contentsOf: url))
            let x = CGFloat(try XCTUnwrap(point["x"])) - app.frame.minX
            let y = CGFloat(try XCTUnwrap(point["y"])) - app.frame.minY
            app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)).tap()
        }
        _ = app.textFields.firstMatch.waitForExistence(timeout: 6)
        let image = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: image)
        attachment.name = "Anycord-login"
        attachment.lifetime = .keepAlways
        add(attachment)
        let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        try image.pngRepresentation.write(to: documents.appendingPathComponent("Anycord-login.png"))
    }
}
