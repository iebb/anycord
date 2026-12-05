import Foundation
import ImageIO
import Vision

// Simulator screenshots use physical pixels, while touch events use points.
let url = URL(fileURLWithPath: CommandLine.arguments[1])
let state = CommandLine.arguments[2]
guard let scale = Double(CommandLine.arguments[3]), scale > 0,
      let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { exit(1) }
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
try VNImageRequestHandler(cgImage: image).perform([request])
let rows = (request.results ?? []).compactMap { observation in
    observation.topCandidates(1).first.map { (text: $0.string.lowercased(), box: observation.boundingBox) }
}
let width = Double(image.width) / scale
let height = Double(image.height) / scale
func centerY(_ box: CGRect) -> Int {
    Int((1.0 - Double(box.midY)) * height)
}
let heading = rows.first { $0.text.contains("sign in with telegram") }
switch state {
case "sign-in":
    guard let heading = heading else { exit(1) }
    // The close button shares the title's row in the centered 440-point dialog.
    let dialogWidth: Double = min(440.0, width - 28.0)
    let closeX = (width + dialogWidth) / 2.0 - 36.0
    print(Int(closeX), centerY(heading.box))
case "channel":
    let header = rows.filter { $0.text.contains("general") && $0.box.midY > 0.65 }.max { $0.box.midY < $1.box.midY }
    let sample = ["mara quinn", "noor park", "rowan ellis", "fluentui"]
    let hasMessages = rows.contains { row in sample.contains { name in row.text.contains(name) } }
    guard heading == nil, let header = header, hasMessages else { exit(1) }
    // On iPhone the channel button is the first control in the header row.
    print(24, centerY(header.box))
case "channels":
    guard rows.contains(where: { $0.text.contains("introductions") }),
          rows.contains(where: { $0.text.contains("announcements") }) else { exit(1) }
default:
    exit(2)
}
