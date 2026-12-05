import Foundation
import Vision

let image = URL(fileURLWithPath: CommandLine.arguments[1])
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
try VNImageRequestHandler(url: image).perform([request])
let labels = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string.lowercased() }
guard labels.contains(where: { $0.contains("connection settings") }),
      labels.contains(where: { $0.contains("direct to telegram") }) else {
    // Do not print recognized text. A sign-in screen can contain account details.
    fputs("The default Telegram connection did not appear on the simulator.\n", stderr)
    exit(1)
}
