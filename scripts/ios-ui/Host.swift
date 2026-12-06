import UIKit

// XCTest needs a host target. The UI test operates the installed release client.
@main
final class ScreenHost: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
}
