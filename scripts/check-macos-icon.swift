import AppKit
import Foundation

// Launch Services can add a mask and padding to the icon. Sample its colors
// after macOS rasterizes it, so Retina scale and icon styling can vary.
func hasAnycordMark(_ icon: NSImage) -> Bool {
    let size = 64
    var pixels = [UInt8](repeating: 0, count: size * size * 4)
    guard let cgImage = icon.cgImage(forProposedRect: nil, context: nil, hints: nil),
          let space = CGColorSpace(name: CGColorSpace.sRGB) else { return false }
    return pixels.withUnsafeMutableBytes { bytes in
        guard let context = CGContext(data: bytes.baseAddress, width: size, height: size,
                                      bitsPerComponent: 8, bytesPerRow: size * 4, space: space,
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue) else { return false }
        context.draw(cgImage, in: CGRect(x: 0, y: 0, width: size, height: size))
        let data = bytes.bindMemory(to: UInt8.self)
        var blurple = 0, white = 0
        for y in 10..<54 {
            for x in 10..<54 {
                let i = (y * size + x) * 4
                let r = Int(data[i]), g = Int(data[i + 1]), b = Int(data[i + 2])
                guard data[i + 3] > 220 else { continue }
                if b > 145 && b - r > 65 && b - g > 55 { blurple += 1 }
                if r > 220 && g > 220 && b > 220 { white += 1 }
            }
        }
        return blurple > 700 && white > 70
    }
}

let bundle = URL(fileURLWithPath: CommandLine.arguments[1]).resolvingSymlinksInPath().standardizedFileURL
let workspace = NSWorkspace.shared
let deadline = Date().addingTimeInterval(15)
repeat {
    let running = workspace.runningApplications.first {
        $0.bundleURL?.resolvingSymlinksInPath().standardizedFileURL.path == bundle.path && $0.isFinishedLaunching
    }
    if let icon = running?.icon, hasAnycordMark(icon), hasAnycordMark(workspace.icon(forFile: bundle.path)) {
        if CommandLine.arguments.count > 2, let tiff = icon.tiffRepresentation,
           let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
            try png.write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
        }
        print("macOS resolved the Anycord artwork for the application bundle and the running app.")
        exit(0)
    }
    RunLoop.current.run(until: Date().addingTimeInterval(0.25))
} while Date() < deadline
fputs("macOS did not resolve the Anycord icon for the running application and its bundle.\n", stderr)
exit(1)
