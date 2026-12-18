Pod::Spec.new do |s|
  s.name           = 'PowerMode'
  s.version        = '1.0.0'
  s.summary        = 'Exposes the system low power mode to JS'
  s.description    = 'Exposes Android battery saver and iOS Low Power Mode to JS'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
    
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
