// Source paths remain stable. Production provides an immutable per-document map.
function resolveAssetPath(path) {
  const assets=globalThis.releaseAssetPaths;
  if(!assets)return path;
  if(!Object.hasOwn(assets,path))throw Error('Asset not in this release: '+path);
  return assets[path];
}
