Pod::Spec.new do |s|
  s.name           = 'OnDeviceOcr'
  s.version        = '1.0.0'
  s.summary        = 'Local on-device Apple Vision OCR module for Fridge Check'
  s.description    = 'Runs VNRecognizeTextRequest entirely on-device with zero external API charges.'
  s.license        = 'MIT'
  s.author         = 'Fridge Check'
  s.homepage       = 'https://github.com/davidlin39/Fridge-Check'
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'Vision', 'UIKit', 'CoreGraphics'

  s.source_files   = '**/*.{h,m,mm,swift}'
end
