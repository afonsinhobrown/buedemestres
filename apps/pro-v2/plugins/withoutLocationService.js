// Remove o LocationTaskService do expo-location (foregroundServiceType="location").
// A app não usa localização em segundo plano; sem isto a Play Console exige
// a declaração de serviço em primeiro plano com vídeo.
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withoutLocationService(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';
    const app = manifest.application[0];
    app.service = (app.service || []).filter(
      (s) => s.$['android:name'] !== 'expo.modules.location.services.LocationTaskService'
    );
    app.service.push({
      $: {
        'android:name': 'expo.modules.location.services.LocationTaskService',
        'tools:node': 'remove',
      },
    });
    return cfg;
  });
};
