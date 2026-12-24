const { withPodfile } = require('expo/config-plugins');

const PODFILE_MARKER = 'Talktray: drop AppTrackingTransparency';

const POST_INSTALL_SNIPPET = `
    # ${PODFILE_MARKER} so the store binary does not reference ATT.
    installer.pods_project.targets.each do |target|
      target.build_configurations.each do |config|
        ldflags = config.build_settings['OTHER_LDFLAGS']
        next if ldflags.nil?
        ldflags = ldflags.split(' ') if ldflags.is_a?(String)
        config.build_settings['OTHER_LDFLAGS'] = ldflags.reject { |flag| flag.to_s.include?('AppTrackingTransparency') }
      end
    end
    installer.aggregate_targets.each do |aggregate_target|
      aggregate_target.user_project.native_targets.each do |target|
        target.build_configurations.each do |config|
          ldflags = config.build_settings['OTHER_LDFLAGS']
          next if ldflags.nil?
          ldflags = ldflags.split(' ') if ldflags.is_a?(String)
          config.build_settings['OTHER_LDFLAGS'] = ldflags.reject { |flag| flag.to_s.include?('AppTrackingTransparency') }
        end
      end
      aggregate_target.user_project.save
    end
    Dir.glob(File.join(installer.sandbox.root, 'Target Support Files', '**', '*.xcconfig')).each do |xcconfig_path|
      xcconfig = File.read(xcconfig_path)
      stripped = xcconfig.gsub(/-weak_framework\s+"?AppTrackingTransparency"?/, '').gsub(/-framework\s+"?AppTrackingTransparency"?/, '')
      File.write(xcconfig_path, stripped) if stripped != xcconfig
    end
`;

function withWithoutAppTrackingTransparency(config) {
  return withPodfile(config, (mod) => {
    const contents = mod.modResults.contents;
    if (contents.includes(PODFILE_MARKER)) {
      return mod;
    }
    if (!contents.includes('post_install do |installer|')) {
      throw new Error('Podfile is missing post_install; cannot strip AppTrackingTransparency');
    }
    mod.modResults.contents = contents.replace(
      'post_install do |installer|',
      `post_install do |installer|${POST_INSTALL_SNIPPET}`,
    );
    return mod;
  });
}

module.exports = withWithoutAppTrackingTransparency;
