import AppKit
import AVFoundation
import PDFKit
import Vision

struct Evidence: Codable {
    var file: String
    var page: Int?
    var seconds: Double?
    var text: String?
    var truncated: Bool?
}
struct Bundle: Codable {
    var count: Int?
    var evidence: [Evidence]
}
enum MediaError: Error {
    case invalidFile, noFrames, failedImage, invalidArguments
}

func save(_ image: CGImage, to url: URL) throws {
    let rep = NSBitmapImageRep(cgImage: image)
    guard let data = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.78]) else {
        throw MediaError.failedImage
    }
    try data.write(to: url)
}

func recognize(_ image: CGImage, limit: Int = 900) -> String {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    guard (try? VNImageRequestHandler(cgImage: image, options: [:]).perform([request])) != nil else { return "" }
    return String((request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
        .joined(separator: "\n").prefix(limit))
}

func extractDeck(_ source: URL, _ output: URL) throws -> Bundle {
    guard let pdf = PDFDocument(url: source), !pdf.isLocked, pdf.pageCount > 0 else {
        throw MediaError.invalidFile
    }
    var evidence: [Evidence] = []
    for index in 0..<min(pdf.pageCount, 5) {
        guard let page = pdf.page(at: index) else { throw MediaError.invalidFile }
        let bounds = page.bounds(for: .cropBox)
        guard bounds.width.isFinite, bounds.height.isFinite, bounds.width > 0, bounds.height > 0 else {
            throw MediaError.invalidFile
        }
        let scale = 1000 / max(bounds.width, bounds.height)
        let image = page.thumbnail(of: NSSize(width: bounds.width * scale, height: bounds.height * scale), for: .cropBox)
        guard let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
            throw MediaError.failedImage
        }
        let name = "slide-\(index + 1).jpg"
        try save(cg, to: output.appendingPathComponent(name))
        let embedded = page.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let text = embedded.count >= 35 ? String(embedded.prefix(2000)) : recognize(cg, limit: 2000)
        evidence.append(Evidence(file: name, page: index + 1, text: text, truncated: embedded.count > 2000 || text.count == 2000))
    }
    return Bundle(count: pdf.pageCount, evidence: evidence)
}

func extractWalkthrough(_ source: URL, _ output: URL) async throws -> Bundle {
    let asset = AVURLAsset(url: source, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
    let duration = try await asset.load(.duration).seconds
    guard duration.isFinite, duration > 0,
          !(try await asset.loadTracks(withMediaType: .video)).isEmpty else {
        throw MediaError.invalidFile
    }
    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.maximumSize = CGSize(width: 864, height: 864)
    let tolerance = CMTime(seconds: min(0.25, duration / 20), preferredTimescale: 1000)
    generator.requestedTimeToleranceBefore = tolerance
    generator.requestedTimeToleranceAfter = tolerance
    var evidence: [Evidence] = []
    for (index, fraction) in [0.16, 0.38, 0.62, 0.85].enumerated() {
        let time = CMTime(seconds: duration * fraction, preferredTimescale: 600)
        guard let result = try? await generator.image(at: time), result.actualTime.seconds.isFinite else { continue }
        let seconds = max(0, result.actualTime.seconds)
        guard !evidence.contains(where: { abs(($0.seconds ?? -1) - seconds) < 0.05 }) else { continue }
        let name = "frame-\(index + 1).jpg"
        try save(result.image, to: output.appendingPathComponent(name))
        evidence.append(Evidence(file: name, seconds: seconds, text: recognize(result.image)))
    }
    guard !evidence.isEmpty else { throw MediaError.noFrames }
    return Bundle(evidence: evidence)
}

do {
    let args = CommandLine.arguments
    guard args.count == 4, ["pdf", "video"].contains(args[1]) else { throw MediaError.invalidArguments }
    let source = URL(fileURLWithPath: args[2])
    let output = URL(fileURLWithPath: args[3])
    let bundle: Bundle
    if args[1] == "pdf" {
        bundle = try extractDeck(source, output)
    } else {
        bundle = try await extractWalkthrough(source, output)
    }
    FileHandle.standardOutput.write(try JSONEncoder().encode(bundle))
} catch {
    FileHandle.standardError.write(Data("\(error)\n".utf8))
    exit(1)
}
