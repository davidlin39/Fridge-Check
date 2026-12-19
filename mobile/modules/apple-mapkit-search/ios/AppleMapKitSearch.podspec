Pod::Spec.new do |s|
  s.name           = 'AppleMapKitSearch'
  s.version        = '1.0.0'
  s.summary        = 'Local Apple MapKit MKLocalSearch module for nearby grocery store discovery'
  s.description    = 'Uses native iOS MapKit MKLocalSearch with zero external API billing.'
  s.author         = 'Fridge Check'
  s.homepage       = 'https://github.com/davidlin39/Fridge-Check'
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'MapKit', 'Contacts'

  s.source_files = '**/*.{h,m,mm,swift}'
end
