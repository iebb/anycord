import XCTest
import UIKit
import Vision

final class Screens: XCTestCase {
    private struct Geometry: Decodable {
        let x, y, header, bottom, viewport, offset: CGFloat
        let open: Bool
        let theme: String
    }

    private func origin() throws -> String {
        let resource = try XCTUnwrap(Bundle(for: Screens.self).url(forResource: "Origin", withExtension: "txt"))
        return try String(contentsOf: resource, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)
    }
    private func setAppearance(_ value: String) async throws {
        let url = try XCTUnwrap(URL(string: try origin() + "/appearance/" + value))
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        let (_, response) = try await URLSession.shared.data(for: request)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 204)
    }
    @MainActor
    private func checkKeyboard(_ keyboard: XCUIElement, light: Bool, screen: String) throws {
        let attachment = XCTAttachment(data: XCUIScreen.main.screenshot().pngRepresentation, uniformTypeIdentifier: "public.png")
        attachment.name = "Anycord-" + screen
        attachment.lifetime = .keepAlways
        add(attachment)
        let pixel = try XCTUnwrap(keyboard.screenshot().image.cgImage)
        let context = try XCTUnwrap(CGContext(data: nil, width: 1, height: 1, bitsPerComponent: 8,
            bytesPerRow: 1, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue))
        context.interpolationQuality = .high
        context.draw(pixel, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        let luminance = try XCTUnwrap(context.data).load(as: UInt8.self)
        if light { XCTAssertGreaterThan(luminance, 146) }
        else { XCTAssertLessThan(luminance, 140) }
    }

    @MainActor
    func testChatKeyboards() async throws {
        continueAfterFailure = false
        let origin = try self.origin()
        let host = XCUIApplication(bundleIdentifier: "chat.anycord.qa.host")
        defer { host.terminate() }
        for (setting, systemDark) in [("dark", false), ("light", true), ("onyx", false), ("system", false), ("system", true)] {
            try await setAppearance(systemDark ? "dark" : "light")
            let screen = "keyboard-" + setting
            let expected = setting == "system" ? (systemDark ? "dark" : "light") : setting
            host.launchEnvironment["ANYCORD_CAPTURE_URL"] = origin + "/?screen=" + screen
            host.launch()
            func geometry(open: Bool) async throws -> Geometry {
                let url = try XCTUnwrap(URL(string: origin + "/geometry/" + screen))
                for _ in 0..<65 {
                    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
                    request.timeoutInterval = 2
                    if let (data, _) = try? await URLSession.shared.data(for: request),
                       let result = try? JSONDecoder().decode(Geometry.self, from: data), result.open == open,
                       result.theme == expected { return result }
                    try await Task.sleep(nanoseconds: 200_000_000)
                }
                throw NSError(domain: "InputGeometry", code: 1, userInfo: [NSLocalizedDescriptionKey: "Missing geometry for " + screen + " (expected " + expected + ", open " + String(open) + ")"])
            }
            let before = try await geometry(open: false)
            host.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: before.x, dy: before.y)).tap()
            let keyboard = host.keyboards.firstMatch
            XCTAssertTrue(keyboard.waitForExistence(timeout: 8), "Expected the iOS software keyboard")
            let after = try await geometry(open: true)
            XCTAssertEqual(after.header, before.header, accuracy: 2)
            XCTAssertEqual(after.offset, 0, accuracy: 2)
            // Some keyboard layouts expose the suggestion row as a separate accessibility element.
            XCTAssertGreaterThanOrEqual(keyboard.frame.minY - after.viewport, -6)
            XCTAssertLessThan(keyboard.frame.minY - after.viewport, 62)
            XCTAssertEqual(after.viewport - after.bottom, 10, accuracy: 4)
            XCTAssertGreaterThanOrEqual(after.header, 18)
            XCTAssertFalse(host.toolbars["Form Controls"].exists)
            try checkKeyboard(keyboard, light: expected == "light", screen: screen + (setting == "system" ? "-" + expected : ""))
            host.terminate()
        }
    }

    @MainActor
    func testOpenTelegramLogin() async throws {
        continueAfterFailure = false
        try await setAppearance("light")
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
        let attachment = XCTAttachment(data: image.pngRepresentation, uniformTypeIdentifier: "public.png")
        attachment.name = "Anycord-login"
        attachment.lifetime = .keepAlways
        add(attachment)

        let field = app.textFields.firstMatch
        if field.exists && field.isHittable {
            field.tap()
        } else {
            let text = VNRecognizeTextRequest()
            try VNImageRequestHandler(cgImage: try XCTUnwrap(image.image.cgImage), options: [:]).perform([text])
            let placeholder = try XCTUnwrap(text.results?.first { $0.topCandidates(1).first?.string.contains("555") == true })
            let box = placeholder.boundingBox
            app.coordinate(withNormalizedOffset: CGVector(dx: box.midX, dy: 1 - box.midY)).tap()
        }
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 8))
        try checkKeyboard(keyboard, light: false, screen: "keyboard-login")

    }
}
