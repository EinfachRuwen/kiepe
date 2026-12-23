// Schreibt out/sidestore.json: Quelle für SideStore/AltStore, damit Updates von selbst angeboten werden.
// Aufruf: node scripts/source.mjs <Basis-Adresse der Downloads>
import { readFileSync, statSync, writeFileSync } from 'node:fs';
const base = process.argv[2]?.replace(/\/$/, '');
if (!base) { console.error('Basis-Adresse fehlt'); process.exit(1); }
const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
const bundleIdentifier = process.env.KIEPE_BUNDLE_ID || 'app.kiepe.mobile';
const v = {
  version, buildVersion: String(process.env.KIEPE_BUILD || 1), date: new Date().toISOString(), minOSVersion: '17.0',
  localizedDescription: process.env.KIEPE_NOTES || 'Neue Version von Kiepe.', downloadURL: `${base}/Kiepe.ipa`, size: statSync('out/Kiepe.ipa').size,
};
writeFileSync('out/sidestore.json', JSON.stringify({
  name: 'Kiepe', identifier: `${bundleIdentifier}.source`, subtitle: 'Einkaufszettel, Rezepte und Essensplan', tintColor: '#2f6b4f',
  apps: [{
    name: 'Kiepe', bundleIdentifier, developerName: 'Kiepe', subtitle: 'Die App zu deiner eigenen Kiepe', category: 'lifestyle', tintColor: '#2f6b4f',
    localizedDescription: 'Einkaufszettel, Rezepte, Essensplan und Kassenbons aus deiner eigenen Kiepe. Funktioniert auch im Funkloch, mit Widgets, Live-Aktivität beim Einkaufen und Küchentimern.',
    iconURL: `${base}/icon.png`, versions: [v],
    // ältere AltStore-Versionen lesen nur diese Felder
    version: v.version, versionDate: v.date, downloadURL: v.downloadURL, size: v.size, versionDescription: v.localizedDescription,
    appPermissions: { entitlements: ['com.apple.security.application-groups'], privacy: {
      NSCameraUsageDescription: 'Strichcodes, Kassenbons und Rezepte lesen', NSMicrophoneUsageDescription: 'Einkäufe ansagen, Kochmodus steuern', NSSpeechRecognitionUsageDescription: 'Einkäufe ansagen, Kochmodus steuern',
      NSPhotoLibraryUsageDescription: 'Fotos von Rezepten und Bons auswählen', NSFaceIDUsageDescription: 'App-Sperre', NSLocationWhenInUseUsageDescription: 'Erinnerung am Laden', NSLocationAlwaysAndWhenInUseUsageDescription: 'Erinnerung am Laden', NSLocalNetworkUsageDescription: 'Kiepe im Heimnetz',
    } },
  }],
  news: [],
}, null, 2));
