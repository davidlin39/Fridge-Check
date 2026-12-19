import Contacts
import ExpoModulesCore
import MapKit

public class AppleMapKitSearchModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AppleMapKitSearch")

    Function("isAvailable") { () -> Bool in
      return true
    }

    AsyncFunction("searchNearby") {
      (query: String, latitude: Double, longitude: Double, radiusMeters: Double) async throws -> [[String: Any]] in
      let center = CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
      let clampedMeters = max(500.0, min(radiusMeters, 50_000.0))
      let region = MKCoordinateRegion(
        center: center,
        latitudinalMeters: clampedMeters * 2.0,
        longitudinalMeters: clampedMeters * 2.0
      )

      let request = MKLocalSearch.Request()
      let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
      request.naturalLanguageQuery = trimmed.isEmpty ? "grocery store supermarket" : trimmed
      request.region = region
      request.resultTypes = .pointOfInterest
      request.pointOfInterestFilter = MKPointOfInterestFilter(including: [.foodMarket, .bakery])

      let search = MKLocalSearch(request: request)
      let response = try await search.start()

      return response.mapItems.compactMap { item -> [String: Any]? in
        guard let name = item.name, !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
          return nil
        }

        let coord = item.placemark.coordinate
        var address = ""
        if let postal = item.placemark.postalAddress {
          let formatter = CNPostalAddressFormatter()
          address = formatter
            .string(from: postal)
            .replacingOccurrences(of: "\n", with: ", ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        } else {
          let parts = [
            item.placemark.subThoroughfare,
            item.placemark.thoroughfare,
            item.placemark.locality,
            item.placemark.administrativeArea,
          ].compactMap { $0 }.filter { !$0.isEmpty }
          address = parts.joined(separator: " ")
        }

        var result: [String: Any] = [
          "name": name,
          "address": address,
          "latitude": coord.latitude,
          "longitude": coord.longitude,
        ]

        if #available(iOS 18.0, *) {
          if let identifier = item.identifier?.rawValue {
            result["providerId"] = identifier
          }
        }

        return result
      }
    }
  }
}
