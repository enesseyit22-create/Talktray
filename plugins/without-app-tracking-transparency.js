const { withDangerousMod, withPodfile } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const PODSPEC_ATT_LINE = /^\s*s\.weak_frameworks\s*=\s*["']AppTrackingTransparency["']\s*$/m;
const PODFILE_MARKER = 'Talktray: drop AppTrackingTransparency';

function stripAttFromGoogleMobileAdsPodspec(projectRoot) {
  const podspecPath = path.join(
    projectRoot,
    'node_modules/react-native-google-mobile-ads/RNGoogleMobileAds.podspec',
  );
  if (!fs.existsSync(podspecPath)) {
    throw new Error(`Missing ${podspecPath}; cannot strip AppTrackingTransparency`);
  }
  const original = fs.readFileSync(podspecPath, 'utf8');
  if (!original.includes('AppTrackingTransparency')) {
    return;
  }
  const next = original.replace(
    PODSPEC_ATT_LINE,
    '  # AppTrackingTransparency omitted: Talktray does not track.',
  );
  if (next === original) {
    throw new Error('Could not remove AppTrackingTransparency from RNGoogleMobileAds.podspec');
  }
  fs.writeFileSync(podspecPath, next);
}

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

function withStripAttPodfile(config) {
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

function withWithoutAppTrackingTransparency(config) {
  config = withDangerousMod(config, [
    'ios',
    async (mod) => {
      stripAttFromGoogleMobileAdsPodspec(mod.modRequest.projectRoot);
      return mod;
    },
  ]);
  return withStripAttPodfile(config);
}

module.exports = withWithoutAppTrackingTransparency;
