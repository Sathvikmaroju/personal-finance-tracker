// Learn more https://docs.expo.dev/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Web is a test tool only (owner decision 2026-12-27); the product is Android-only.
// expo-sqlite on web (SDK 58 docs): serve the wa-sqlite .wasm file, and send the COEP and COOP
// headers so the browser allows SharedArrayBuffer. These apply to the local dev server only.
config.resolver.assetExts.push('wasm');
config.server.enhanceMiddleware = (middleware) => {
  return (req, res, next) => {
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    middleware(req, res, next);
  };
};

module.exports = config;
