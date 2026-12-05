import AppKit
import Foundation

// Launch Services can add a mask and padding to the icon. Sample its colors
// after macOS rasterizes it, so Retina scale and icon styling can vary.
func colors(_ icon: NSImage?) -> (blurple: Int, white: Int) {
    let size = 64
    var pixels = [UInt8](repeating: 0, count: size * size * 4)
    guard let cgImage = icon?.cgImage(forProposedRect: nil, context: nil, hints: nil),
          let space = CGColorSpace(name: CGColorSpace.sRGB) else { return (0, 0) }
    return pixels.withUnsafeMutableBytes { (bytes: UnsafeMutableRawBufferPointer) in
        guard let context = CGContext(data: bytes.baseAddress, width: size, height: size,
                                      bitsPerComponent: 8, bytesPerRow: size * 4, space: space,
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue) else { return (0, 0) }
        context.draw(cgImage, in: CGRect(x: 0, y: 0, width: size, height: size))
        context.flush()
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
        return (blurple, white)
    }
}

let bundle = URL(fileURLWithPath: CommandLine.arguments[1]).resolvingSymlinksInPath().standardizedFileURL
let pid = Int32(CommandLine.arguments[2])!
let workspace = NSWorkspace.shared
let deadline = Date().addingTimeInterval(15)
let output = CommandLine.arguments.count > 3 ? URL(fileURLWithPath: CommandLine.arguments[3]) : nil
func save(_ image: NSImage?, to url: URL?) throws {
    if let url, let tiff = image?.tiffRepresentation,
       let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try png.write(to: url)
    }
}
repeat {
    let runningIcon = NSRunningApplication(processIdentifier: pid)?.icon
    let dock = colors(runningIcon), finder = colors(workspace.icon(forFile: bundle.path))
    if dock.blurple > 700 && dock.white > 70 && finder.blurple > 700 && finder.white > 70 {
        try save(runningIcon, to: output)
        print("macOS resolved the Anycord artwork for the application bundle and the running app.")
        exit(0)
    }
    RunLoop.current.run(until: Date().addingTimeInterval(0.25))
} while Date() < deadline
let running = NSRunningApplication(processIdentifier: pid)
let finder = workspace.icon(forFile: bundle.path)
try save(running?.icon, to: output)
try save(finder, to: output?.deletingLastPathComponent().appendingPathComponent("Anycord-finder.png"))
print("Running bundle \(running?.bundleIdentifier ?? "unknown") at \(running?.bundleURL?.path ?? "unknown"). Dock pixels \(colors(running?.icon)), Finder pixels \(colors(finder)), reference pixels \(colors(NSImage(contentsOfFile: "public/icon-512.png"))).")
fputs("macOS did not resolve the Anycord icon for the running application and its bundle.\n", stderr)
exit(1)
