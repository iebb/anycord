import AppKit
import Foundation

// Icon Services supplies lazy NSImage representations. Render the same TIFF
// that macOS exports for the icon before comparing it with the shipped mark.
func bitmap(_ image: NSImage?) -> NSBitmapImageRep? {
    guard let tiff = image?.tiffRepresentation else { return nil }
    return NSBitmapImageRep(data: tiff)
}

func samples(_ bitmap: NSBitmapImageRep?) -> [UInt8]? {
    let size = 48
    guard let image = bitmap?.cgImage, let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
    var pixels = [UInt8](repeating: 0, count: size * size * 4)
    let drew = pixels.withUnsafeMutableBytes { (bytes: UnsafeMutableRawBufferPointer) -> Bool in
        guard let context = CGContext(data: bytes.baseAddress, width: size, height: size,
                                      bitsPerComponent: 8, bytesPerRow: size * 4, space: space,
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue) else { return false }
        context.interpolationQuality = .high
        context.draw(image, in: CGRect(x: 0, y: 0, width: size, height: size))
        context.flush()
        return true
    }
    return drew ? pixels : nil
}

func difference(_ image: NSBitmapImageRep?, from reference: [UInt8]) -> Double {
    guard let actual = samples(image) else { return .infinity }
    let error = zip(actual, reference).reduce(0) { $0 + abs(Int($1.0) - Int($1.1)) }
    return Double(error) / Double(reference.count)
}

func save(_ image: NSBitmapImageRep?, to url: URL?) throws {
    if let url, let png = image?.representation(using: .png, properties: [:]) { try png.write(to: url) }
}

let bundle = URL(fileURLWithPath: CommandLine.arguments[1]).standardizedFileURL
let pid = Int32(CommandLine.arguments[2])!
let output = CommandLine.arguments.count > 3 ? URL(fileURLWithPath: CommandLine.arguments[3]) : nil
guard let reference = samples(bitmap(NSImage(contentsOfFile: "public/icon-512.png"))) else {
    fatalError("Cannot read the reference Anycord artwork.")
}

let deadline = Date().addingTimeInterval(15)
repeat {
    let dock = bitmap(NSRunningApplication(processIdentifier: pid)?.icon)
    let finder = bitmap(NSWorkspace.shared.icon(forFile: bundle.path))
    let dockDifference = difference(dock, from: reference)
    let finderDifference = difference(finder, from: reference)
    if dockDifference < 12 && finderDifference < 12 {
        try save(dock, to: output)
        print("Finder and the running application resolved the Anycord artwork (mean channel differences \\(finderDifference), \\(dockDifference) out of 255).")
        exit(0)
    }
    if Date() >= deadline {
        try save(dock, to: output)
        try save(finder, to: output?.deletingLastPathComponent().appendingPathComponent("Anycord-finder.png"))
        print("Unexpected macOS artwork. Finder difference \\(finderDifference), running app difference \\(dockDifference).")
        exit(1)
    }
    RunLoop.current.run(until: Date().addingTimeInterval(0.25))
} while true
