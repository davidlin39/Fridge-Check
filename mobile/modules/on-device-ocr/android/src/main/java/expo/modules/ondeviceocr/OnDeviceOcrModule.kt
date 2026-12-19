package expo.modules.ondeviceocr

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

class OnDeviceOcrModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("OnDeviceOcr")

    Function("isAvailable") {
      true
    }

    AsyncFunction("recognizeText") { imageUri: String, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.reject("OCR_NO_CONTEXT", "Android context unavailable for on-device OCR.", null)
        return@AsyncFunction
      }

      try {
        val uri = Uri.parse(imageUri)
        val image = InputImage.fromFilePath(context, uri)
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)

        recognizer.process(image)
          .addOnSuccessListener { visionText ->
            val imgWidth = max(1, image.width).toDouble()
            val imgHeight = max(1, image.height).toDouble()

            data class BoxLine(
              val text: String,
              val x: Double,
              val y: Double,
              val width: Double,
              val height: Double
            )

            val rawLines = mutableListOf<BoxLine>()
            for (block in visionText.textBlocks) {
              for (line in block.lines) {
                val box = line.boundingBox
                if (box != null) {
                  rawLines.add(
                    BoxLine(
                      text = line.text,
                      x = box.left / imgWidth,
                      y = box.top / imgHeight,
                      width = box.width() / imgWidth,
                      height = box.height() / imgHeight
                    )
                  )
                } else {
                  rawLines.add(BoxLine(line.text, 0.0, 0.0, 1.0, 0.02))
                }
              }
            }

            // Strict weak ordering avoids TimSort IllegalArgumentException on slanted receipts.
            rawLines.sortWith(compareBy<BoxLine>({ it.y }, { it.x }))

            val mergedRows = mutableListOf<MutableList<BoxLine>>()
            for (line in rawLines) {
              val last = mergedRows.lastOrNull()
              val anchor = last?.firstOrNull()
              if (last != null && anchor != null) {
                val tol = max(0.012, min(anchor.height, line.height) * 0.55)
                if (abs(anchor.y - line.y) <= tol) {
                  last.add(line)
                  continue
                }
              }
              mergedRows.add(mutableListOf(line))
            }
            for (row in mergedRows) {
              row.sortBy { it.x }
            }

            val linesOut = mutableListOf<Map<String, Any>>()
            val joined = mutableListOf<String>()
            for (row in mergedRows) {
              row.sortBy { it.x }
              val rowText = row.joinToString("  ") { it.text }
              joined.add(rowText)
              val first = row.first()
              linesOut.add(
                mapOf(
                  "text" to rowText,
                  "x" to first.x,
                  "y" to first.y,
                  "width" to row.maxOf { it.x + it.width - first.x },
                  "height" to first.height
                )
              )
            }

            promise.resolve(
              mapOf(
                "engine" to "android-mlkit",
                "text" to joined.joinToString("\n"),
                "lines" to linesOut
              )
            )
          }
          .addOnFailureListener { e ->
            promise.reject("OCR_MLKIT_FAILED", e.message ?: "On-device ML Kit OCR failed.", e)
          }
      } catch (e: Exception) {
        promise.reject("OCR_IMAGE_LOAD_FAILED", e.message ?: "Failed to load receipt image.", e)
      }
    }
  }
}
