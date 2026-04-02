const { execSync } = require('child_process');
const path = require('path');

exports.default = async function afterPack(context) {
  const { appOutDir, electronPlatformName } = context;

  if (electronPlatformName === 'mac') {
    const appPath = path.join(appOutDir, 'Web Curator.app');
    const entitlements = path.join(__dirname, 'resources', 'entitlements.plist');

    console.log('Ad-hoc signing with entitlements for local use...');

    // Ad-hoc sign with entitlements — this avoids Gatekeeper issues for local builds
    // and ensures the app can request screen recording + microphone permissions
    try {
      execSync(
        `codesign --force --deep --sign - --entitlements "${entitlements}" "${appPath}"`,
        { stdio: 'inherit' }
      );
      console.log('Ad-hoc signing complete');
    } catch (e) {
      console.error('Ad-hoc signing failed:', e.message);
    }
  }
};
