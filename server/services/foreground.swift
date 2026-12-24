// The input is an orientation-normalized preview. Return an 8-bit grayscale PNG on stdout.
import Foundation
import Vision
import CoreImage

if #available(macOS 14.0, *) {
    do {
        let data = FileHandle.standardInput.readDataToEndOfFile()
        let handler = VNImageRequestHandler(data: data, options: [:])
        let request = VNGenerateForegroundInstanceMaskRequest()
        try handler.perform([request])
        guard let observation = request.results?.first, !observation.allInstances.isEmpty else {
            exit(0)
        }
        let mask = try observation.generateScaledMaskForImage(
            forInstances: observation.allInstances, from: handler
        )
        let context = CIContext(options: [.workingColorSpace: NSNull()])
        guard let png = context.pngRepresentation(
            of: CIImage(cvPixelBuffer: mask), format: .L8, colorSpace: CGColorSpaceCreateDeviceGray()
        ) else { exit(1) }
        FileHandle.standardOutput.write(png)
    } catch {
        FileHandle.standardError.write(Data(error.localizedDescription.utf8))
        exit(1)
    }
} else {
    exit(1)
}
