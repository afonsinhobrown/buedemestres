// Android 16 (targetSdk 36) liga o "predictive back" por defeito e deixa de chamar
// Activity.onBackPressed(). O React Native 0.76 (Expo SDK 52) ainda depende desse
// método, por isso sem isto o botão "voltar" fecharia a app em vez de recuar um ecrã.
// Remover quando a app passar para um Expo SDK com suporte nativo (SDK 54+).
const { withAndroidManifest } = require('expo/config-plugins')

module.exports = function withLegacyBackHandling(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0]
    if (app) app.$['android:enableOnBackInvokedCallback'] = 'false'
    return cfg
  })
}
