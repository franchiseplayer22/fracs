const { withAppBuildGradle } = require('expo/config-plugins')

const SIGNING_BLOCK = `        dappStore {
            def keystorePath = findProperty("dappKeystorePath") ?: System.getenv("DAPP_KEYSTORE_PATH")
            if (keystorePath) {
                storeFile file(keystorePath)
                storePassword findProperty("dappKeystorePwd") ?: System.getenv("DAPP_KEYSTORE_PWD")
                keyAlias findProperty("dappKeyAlias") ?: System.getenv("DAPP_KEY_ALIAS") ?: "fracs"
                keyPassword findProperty("dappKeyPwd") ?: System.getenv("DAPP_KEY_PWD")
            }
        }`

function patchBuildGradle(contents) {
  let out = contents

  // 1. Add dappStore signingConfig alongside existing debug signingConfig
  if (!out.includes('dappStore {')) {
    out = out.replace(
      /(signingConfigs\s*\{\s*debug\s*\{[\s\S]*?\n\s*\})/,
      `$1\n${SIGNING_BLOCK}`,
    )
  }

  // 2. Point buildTypes.release at signingConfigs.dappStore (not debug)
  out = out.replace(
    /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/,
    '$1signingConfig signingConfigs.dappStore',
  )

  return out
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = patchBuildGradle(cfg.modResults.contents)
    return cfg
  })
}
