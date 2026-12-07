import UIKit
import WebKit
import Photos
import UniformTypeIdentifiers

// WKContentView asks its owning web view for the form accessory. The keyboard itself
// stays under UIKit's control, including dictation, suggestions and third-party IMEs.
final class ComposerWebView: WKWebView {
    override var inputAccessoryView: UIView? { nil }

    let composer = ComposerBridge()

    override init(frame: CGRect, configuration: WKWebViewConfiguration) {
        super.init(frame: frame, configuration: configuration)
        composer.webView = self
        configuration.userContentController.addScriptMessageHandler(composer, contentWorld: .page, name: "anycordComposer")
    }
    required init?(coder: NSCoder) { fatalError("Use init(frame:configuration:)") }
}

final class ComposerBridge: NSObject, WKScriptMessageHandlerWithReply {
    weak var webView: WKWebView?
    var port: Int?
    private let images = PHCachingImageManager()
    private let limit = 20 * 1024 * 1024

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping (Any?, String?) -> Void) {
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, let body = message.body as? [String: Any], let action = body["action"] as? String else {
            reply(nil, "Unavailable here."); return
        }
        // Only the bundled launcher knows which port the embedded server just opened.
        if action == "connect", origin.protocol == "capacitor", origin.host == "localhost",
           let port = body["port"] as? Int, (1...65535).contains(port) {
            self.port = port
            reply(true, nil); return
        }
        guard origin.protocol == "http", origin.host == "127.0.0.1", port == origin.port else {
            reply(nil, "Unavailable here."); return
        }
        switch action {
        case "theme":
            let style: UIUserInterfaceStyle
            switch body["value"] as? String {
            case "dark", "onyx": style = .dark
            case "light": style = .light
            case "system": style = .unspecified
            default: reply(nil, "Unknown appearance."); return
            }
            webView?.window?.overrideUserInterfaceStyle = style
            reply(true, nil)
        case "photos", "requestPhotos":
            Task { @MainActor in
                var status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
                if action == "requestPhotos" && status == .notDetermined {
                    status = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
                }
                guard status == .authorized || status == .limited else {
                    reply(["status": status == .notDetermined ? "ask" : "denied", "items": []] as [String: Any], nil)
                    return
                }
                let options = PHFetchOptions()
                options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
                options.predicate = NSPredicate(format: "mediaType IN %@", [PHAssetMediaType.image.rawValue, PHAssetMediaType.video.rawValue])
                options.fetchLimit = 48
                let assets = PHAsset.fetchAssets(with: options)
                var items = [[String: Any]]()
                for index in 0..<assets.count {
                    let asset = assets.object(at: index)
                    var item: [String: Any] = ["id": asset.localIdentifier, "duration": Int(asset.duration.rounded()), "video": asset.mediaType == .video]
                    if let thumbnail = await thumbnail(for: asset) { item["thumbnail"] = thumbnail }
                    items.append(item)
                }
                reply(["status": status == .limited ? "limited" : "authorized", "items": items] as [String: Any], nil)
            }
        case "attachment":
            let access = PHPhotoLibrary.authorizationStatus(for: .readWrite)
            guard access == .authorized || access == .limited, let id = body["id"] as? String,
                  let asset = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject else {
                reply(nil, "This photo or video is no longer available."); return
            }
            let type: PHAssetResourceType = asset.mediaType == .video ? .video : .photo
            guard let resource = PHAssetResource.assetResources(for: asset).first(where: { $0.type == type }) else {
                reply(nil, "Choose this item using Photos."); return
            }
            if asset.mediaType == .image && ![UTType.jpeg.identifier, UTType.png.identifier, UTType.gif.identifier, UTType.webP.identifier].contains(resource.uniformTypeIdentifier) {
                let options = PHImageRequestOptions()
                options.isNetworkAccessAllowed = true
                options.deliveryMode = .highQualityFormat
                images.requestImage(for: asset, targetSize: CGSize(width: 2560, height: 2560), contentMode: .aspectFit, options: options) { image, info in
                    if (info?[PHImageResultIsDegradedKey] as? Bool) == true { return }
                    guard let data = image?.jpegData(compressionQuality: 0.9), data.count <= self.limit else {
                        reply(nil, "Could not prepare this photo. Try Photos."); return
                    }
                    let name = (resource.originalFilename as NSString).deletingPathExtension + ".jpg"
                    reply(["name": name, "type": "image/jpeg", "base64": data.base64EncodedString()], nil)
                }
            } else { read(resource, reply: reply) }
        default: reply(nil, "Unknown action.")
        }
    }

    private func thumbnail(for asset: PHAsset) async -> String? {
        let options = PHImageRequestOptions()
        // Fast-format requests can return nil before Photos has cached a new import.
        options.deliveryMode = .highQualityFormat
        options.resizeMode = .fast
        return await withCheckedContinuation { continuation in
            images.requestImage(for: asset, targetSize: CGSize(width: 200, height: 200), contentMode: .aspectFill, options: options) { image, info in
                if info?[PHImageResultIsDegradedKey] as? Bool == true { return }
                continuation.resume(returning: image?.jpegData(compressionQuality: 0.68)?.base64EncodedString())
            }
        }
    }

    private func read(_ resource: PHAssetResource, reply: @escaping (Any?, String?) -> Void) {
        let manager = PHAssetResourceManager.default()
        let options = PHAssetResourceRequestOptions()
        options.isNetworkAccessAllowed = true
        let maxBytes = limit
        let buffer = AssetBuffer(limit: maxBytes)
        let id = manager.requestData(for: resource, options: options, dataReceivedHandler: { chunk in
            buffer.append(chunk)
        }, completionHandler: { error in
            let (data, tooLarge) = buffer.result()
            let problem = tooLarge ? "Choose a file under 20 MB." : error == nil && !data.isEmpty ? nil : "Could not load this item. Try Photos."
            let file: [String: String]? = problem == nil ? ["name": resource.originalFilename,
                "type": UTType(resource.uniformTypeIdentifier)?.preferredMIMEType ?? "application/octet-stream",
                "base64": data.base64EncodedString()] : nil
            DispatchQueue.main.async { reply(file, problem) }
        })
        buffer.setRequest(id)
    }
}

private final class AssetBuffer: @unchecked Sendable {
    private let lock = NSLock()
    private let limit: Int
    private var bytes = Data()
    private var tooLarge = false
    private var request: PHAssetResourceDataRequestID?
    init(limit: Int) { self.limit = limit }

    func setRequest(_ id: PHAssetResourceDataRequestID) {
        lock.lock()
        request = id
        let cancel = tooLarge
        lock.unlock()
        if cancel { PHAssetResourceManager.default().cancelDataRequest(id) }
    }
    func append(_ chunk: Data) {
        lock.lock()
        guard !tooLarge else { lock.unlock(); return }
        if chunk.count <= limit - bytes.count { bytes.append(chunk); lock.unlock(); return }
        tooLarge = true
        bytes.removeAll()
        let id = request
        lock.unlock()
        if let id { PHAssetResourceManager.default().cancelDataRequest(id) }
    }
    func result() -> (Data, Bool) {
        lock.lock(); defer { lock.unlock() }
        return (bytes, tooLarge)
    }
}

// Keep the web viewport's top edge under the status bar and its bottom edge at the
// docked keyboard. WebKit then lays out chat and its scrollable message list once.
final class ComposerWindow: UIViewController {
    private let content: UIViewController
    private var bottom: NSLayoutConstraint!
    private var colorObservation: NSKeyValueObservation?
    private var barStyle: UIStatusBarStyle = .lightContent
    override var preferredStatusBarStyle: UIStatusBarStyle { barStyle }

    init(_ content: UIViewController) {
        self.content = content
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError("Use init(_:)") }

    override func viewDidLoad() {
        super.viewDidLoad()
        addChild(content)
        let web = content.view as! ComposerWebView
        web.translatesAutoresizingMaskIntoConstraints = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        view.addSubview(web)
        bottom = web.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        NSLayoutConstraint.activate([web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.trailingAnchor), web.topAnchor.constraint(equalTo: view.topAnchor), bottom])
        content.didMove(toParent: self)
        colorObservation = web.observe(\.themeColor, options: [.initial, .new]) { [weak self] web, _ in
            DispatchQueue.main.async {
                guard let self else { return }
                let color = web.themeColor ?? UIColor(white: 0.07, alpha: 1)
                var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
                color.getRed(&r, green: &g, blue: &b, alpha: &a)
                self.barStyle = 0.2126*r + 0.7152*g + 0.0722*b > 0.55 ? .darkContent : .lightContent
                self.view.backgroundColor = color
                self.setNeedsStatusBarAppearanceUpdate()
            }
        }
        for name in [UIResponder.keyboardWillChangeFrameNotification, UIResponder.keyboardWillHideNotification] {
            NotificationCenter.default.addObserver(self, selector: #selector(keyboardChanged(_:)), name: name, object: nil)
        }
    }

    @objc private func keyboardChanged(_ note: Notification) {
        guard let window = view.window, let info = note.userInfo,
              let screenFrame = info[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
        if let screen = note.object as? UIScreen, screen !== window.screen { return }
        let frame = view.convert(screenFrame, from: window.screen.coordinateSpace)
        let docked = frame.maxY >= view.bounds.maxY - 1 && frame.width >= view.bounds.width - 1
        let height = note.name == UIResponder.keyboardWillHideNotification || !docked ? 0 : max(0, view.bounds.maxY - frame.minY)
        guard bottom.constant != -height else { return }
        bottom.constant = -height
        let duration = info[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double ?? 0.25
        let curve = info[UIResponder.keyboardAnimationCurveUserInfoKey] as? UInt ?? 7
        UIView.animate(withDuration: duration, delay: 0, options: [.beginFromCurrentState, UIView.AnimationOptions(rawValue: curve << 16)]) {
            self.view.layoutIfNeeded()
        }
        (content.view as? WKWebView)?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('anycord-keyboard',{detail:\(Int(height.rounded()))}))")
    }
}
