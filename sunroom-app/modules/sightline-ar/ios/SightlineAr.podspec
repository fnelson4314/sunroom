Pod::Spec.new do |s|
  s.name           = 'SightlineAr'
  s.version        = '1.0.0'
  s.summary        = 'ARKit capture for the Sunroom app'
  s.description    = 'Finds the ground, draws the room full size in the yard and takes the photo with the camera pose and lens.'
  s.author         = 'Sightline Design LLC'
  s.homepage       = 'https://sightlinedesignllc.com'
  s.license        = { :type => 'Proprietary' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.frameworks     = 'ARKit', 'SceneKit', 'CoreImage'

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift}"
end
