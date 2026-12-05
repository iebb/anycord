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
let heading = rows.first { $0.text.contains("sign in with telegram") }
switch state {
case "sign-in":
    guard let heading = heading else { exit(1) }
    // The close button shares the title's row in the centered 440-point dialog.
    print(Int(width / 2 + min(440, width - 28) / 2 - 36), Int((1 - heading.box.midY) * height))
case "channel":
    let header = rows.filter { $0.text.contains("general") && $0.box.midY > 0.65 }.max { $0.box.midY < $1.box.midY }
    guard heading == nil, let header = header,
          rows.contains(where: { row in ["mara quinn", "noor park", "rowan ellis", "fluentui"].contains(where: row.text.contains) }) else { exit(1) }
    // On iPhone the channel button is the first control in the header row.
    print(24, Int((1 - header.box.midY) * height))
case "channels":
    guard rows.contains(where: { $0.text.contains("introductions") }),
          rows.contains(where: { $0.text.contains("announcements") }) else { exit(1) }
default:
    exit(2)
}
