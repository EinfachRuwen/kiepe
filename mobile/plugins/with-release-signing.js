// Android: Release mit dem eigenen Schlüssel signieren, wenn KIEPE_KEYSTORE gesetzt ist (scripts/android.sh, CI).
// Ohne Schlüssel bleibt es beim Test-Schlüssel der Vorlage. Wichtig: Updates brauchen immer denselben Schlüssel.
const { withAppBuildGradle } = require('expo/config-plugins');

const OWN = `
        if (System.getenv('KIEPE_KEYSTORE')) {
            kiepe {
                storeFile file(System.getenv('KIEPE_KEYSTORE'))
                storePassword System.getenv('KIEPE_KEYSTORE_PASSWORD')
                keyAlias System.getenv('KIEPE_KEY_ALIAS') ?: 'kiepe'
                keyPassword System.getenv('KIEPE_KEYSTORE_PASSWORD')
            }
        }`;
module.exports = (config) => withAppBuildGradle(config, (c) => {
  let s = c.modResults.contents;
  if (!s.includes('KIEPE_KEYSTORE')) {
    s = s.replace(/signingConfigs \{/, (m) => m + OWN);
    const at = s.indexOf('release {', s.indexOf('buildTypes {'));
    const cut = s.indexOf('signingConfig signingConfigs.debug', at);
    if (at < 0 || cut < 0) throw new Error('with-release-signing: build.gradle sieht anders aus als erwartet');
    s = s.slice(0, cut) + "signingConfig System.getenv('KIEPE_KEYSTORE') ? signingConfigs.kiepe : signingConfigs.debug" + s.slice(cut + 'signingConfig signingConfigs.debug'.length);
  }
  c.modResults.contents = s;
  return c;
});
