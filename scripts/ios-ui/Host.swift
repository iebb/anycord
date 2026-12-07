import UIKit
import WebKit

@main
final class ScreenHost: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: nil, sessionRole: session.role)
        config.delegateClass = PreviewScene.self
        return config
    }
}

final class PreviewScene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        let controller = UIViewController()
        window.overrideUserInterfaceStyle = .dark
        let view = WKWebView(frame: .zero)
        view.scrollView.contentInsetAdjustmentBehavior = .never
        controller.view = view
        window.rootViewController = controller
        self.window = window
        window.makeKeyAndVisible()
        // This host is built in the test project only. Load the compiled mobile client with the local fixture.
        if let origin = ProcessInfo.processInfo.environment["ANYCORD_CAPTURE_URL"],
           let url = URL(string: origin), url.scheme == "http", url.host == "127.0.0.1" {
            view.load(URLRequest(url: url))
        }
    }
}
