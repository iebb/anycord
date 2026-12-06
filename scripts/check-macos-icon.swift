import AppKit
import Foundation

let sampleSize = 48

// Icon Services supplies lazy NSImage representations. Render the same TIFF
// that macOS exports for the icon before comparing it with the shipped mark.
func bitmap(_ image: NSImage?) -> NSBitmapImageRep? {
    guard let tiff = image?.tiffRepresentation else { return nil }
    return NSBitmapImageRep(data: tiff)
}

func samples(_ bitmap: NSBitmapImageRep?) -> [UInt8]? {
    let size = sampleSize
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

func difference(_ actual: [UInt8]?, from reference: [UInt8]) -> Double {
    guard let actual else { return .infinity }
    let error = zip(actual, reference).reduce(0) { $0 + abs(Int($1.0) - Int($1.1)) }
    return Double(error) / Double(reference.count)
}

func insets(_ pixels: [UInt8]?) -> [Int] {
    guard let pixels else { return [] }
    let axis = 0..<sampleSize
    let mid = sampleSize / 2
    func visible(_ x: Int, _ y: Int) -> Bool { pixels[(y * sampleSize + x) * 4 + 3] >= 128 }
    guard let left = axis.first(where: { visible($0, mid) }), let right = axis.last(where: { visible($0, mid) }),
          let top = axis.first(where: { visible(mid, $0) }), let bottom = axis.last(where: { visible(mid, $0) })
    else { return [] }
    return [left, sampleSize - 1 - right, top, sampleSize - 1 - bottom]
}

func fitsDockGrid(_ margins: [Int]) -> Bool {
    // A 100/1024 inset is about 5 px on this grid. Allow one pixel for system resampling.
    margins.count == 4 && margins.allSatisfy { (4...6).contains($0) }
}

func save(_ image: NSBitmapImageRep?, to url: URL?) throws {
    if let url, let png = image?.representation(using: .png, properties: [:]) { try png.write(to: url) }
}

let bundle = URL(fileURLWithPath: CommandLine.arguments[1]).standardizedFileURL
let pid = Int32(CommandLine.arguments[2])!
let output = CommandLine.arguments.count > 3 ? URL(fileURLWithPath: CommandLine.arguments[3]) : nil
guard let reference = samples(bitmap(NSImage(contentsOfFile: "desktop/Anycord-mac.png"))) else {
    fatalError("Cannot read the reference Anycord artwork.")
}

let deadline = Date().addingTimeInterval(15)
repeat {
    let dock = bitmap(NSRunningApplication(processIdentifier: pid)?.icon)
    let finder = bitmap(NSWorkspace.shared.icon(forFile: bundle.path))
    let dockPixels = samples(dock)
    let finderPixels = samples(finder)
    let dockDifference = difference(dockPixels, from: reference)
    let finderDifference = difference(finderPixels, from: reference)
    let dockInsets = insets(dockPixels)
    let finderInsets = insets(finderPixels)
    if dockDifference < 12 && finderDifference < 12 && fitsDockGrid(dockInsets) && fitsDockGrid(finderInsets) {
        try save(dock, to: output)
        print("Anycord icon insets at 48 px: Finder \(finderInsets), running application \(dockInsets).")
        exit(0)
    }
    if Date() >= deadline {
        try save(dock, to: output)
        try save(finder, to: output?.deletingLastPathComponent().appendingPathComponent("Anycord-finder.png"))
        print("Unexpected macOS artwork. Finder difference \(finderDifference), insets \(finderInsets). Running app difference \(dockDifference), insets \(dockInsets).")
        exit(1)
    }
    RunLoop.current.run(until: Date().addingTimeInterval(0.25))
} while true
