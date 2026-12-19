import ExpoModulesCore
import UIKit
import Vision

public class OnDeviceOcrModule: Module {
  public func definition() -> ModuleDefinition {
    Name("OnDeviceOcr")

    Function("isAvailable") { () -> Bool in
      return true
    }

    AsyncFunction("recognizeText") { (imageUri: String, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        guard let url = URL(string: imageUri) ?? Optional(URL(fileURLWithPath: imageUri)),
              let data = try? Data(contentsOf: url),
              let uiImage = UIImage(data: data),
              let cgImage = uiImage.cgImage else {
          promise.reject("OCR_IMAGE_LOAD_FAILED", "Could not load receipt image for on-device OCR.")
          return
        }

        let request = VNRecognizeTextRequest { request, error in
          if let error = error {
            promise.reject("OCR_VISION_FAILED", error.localizedDescription)
            return
          }

          let observations = (request.results as? [VNRecognizedTextObservation]) ?? []
          struct BoxLine {
            let text: String
            let x: Double
            let y: Double
            let width: Double
            let height: Double
            let confidence: Double
          }

          var rawLines: [BoxLine] = []
          for obs in observations {
            guard let top = obs.topCandidates(1).first else { continue }
            let box = obs.boundingBox
            // Vision uses bottom-left origin; flip Y to top-left origin for receipt reading order.
            let topY = 1.0 - Double(box.origin.y + box.size.height)
            rawLines.append(BoxLine(
              text: top.string,
              x: Double(box.origin.x),
              y: max(0.0, topY),
              width: Double(box.size.width),
              height: Double(box.size.height),
              confidence: Double(top.confidence)
            ))
          }

          // Group items on approximately the same visual row and sort left-to-right.
          rawLines.sort { a, b in
            let rowTolerance = max(0.012, min(a.height, b.height) * 0.55)
            if abs(a.y - b.y) <= rowTolerance {
              return a.x < b.x
            }
            return a.y < b.y
          }

          // Merge horizontally aligned fragments on the same receipt row (e.g. item name + right-aligned price).
          var mergedRows: [[BoxLine]] = []
          for line in rawLines {
            if var lastRow = mergedRows.last, let anchor = lastRow.first {
              let rowTolerance = max(0.012, min(anchor.height, line.height) * 0.55)
              if abs(anchor.y - line.y) <= rowTolerance {
                lastRow.append(line)
                mergedRows[mergedRows.count - 1] = lastRow
                continue
              }
            }
            mergedRows.append([line])
          }

          var lineDicts: [[String: Any]] = []
          var joinedLines: [String] = []

          for row in mergedRows {
            let sortedRow = row.sorted { $0.x < $1.x }
            let rowText = sortedRow.map { $0.text }.joined(separator: "  ")
            joinedLines.append(rowText)
            if let first = sortedRow.first {
              let avgConf = sortedRow.reduce(0.0) { $0 + $1.confidence } / Double(sortedRow.count)
              lineDicts.append([
                "text": rowText,
                "x": first.x,
                "y": first.y,
                "width": sortedRow.reduce(0.0) { max($0, $1.x + $1.width - first.x) },
                "height": first.height,
                "confidence": avgConf
              ])
            }
          }

          promise.resolve([
            "engine": "apple-vision",
            "text": joinedLines.joined(separator: "\n"),
            "lines": lineDicts
          ])
        }

        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        request.recognitionLanguages = ["en-US"]

        let handler = VNImageRequestHandler(cgImage: cgImage, orientation: Self.cgOrientation(from: uiImage.imageOrientation), options: [:])
        do {
          try handler.perform([request])
        } catch {
          promise.reject("OCR_PERFORM_FAILED", error.localizedDescription)
        }
      }
    }
  }

  private static func cgOrientation(from orientation: UIImage.Orientation) -> CGImagePropertyOrientation {
    switch orientation {
    case .up: return .up
    case .down: return .down
    case .left: return .left
    case .right: return .right
    case .upMirrored: return .upMirrored
    case .downMirrored: return .downMirrored
    case .leftMirrored: return .leftMirrored
    case .rightMirrored: return .rightMirrored
    @unknown default: return .up
    }
  }
}
