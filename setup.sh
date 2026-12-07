#!/usr/bin/env sh
# Mengunduh library (three.js + cannon-es) ke ./lib agar game berjalan tanpa CDN.
set -e
V=0.170.0
B="https://cdn.jsdelivr.net/npm/three@$V"
mkdir -p lib/three/build lib/three/examples/jsm/objects lib/three/examples/jsm/postprocessing lib/three/examples/jsm/shaders
curl -fsSL "$B/build/three.module.js" -o lib/three/build/three.module.js
for f in objects/Sky.js postprocessing/EffectComposer.js postprocessing/RenderPass.js postprocessing/ShaderPass.js postprocessing/MaskPass.js postprocessing/Pass.js postprocessing/UnrealBloomPass.js postprocessing/OutputPass.js shaders/CopyShader.js shaders/LuminosityHighPassShader.js shaders/OutputShader.js; do
  curl -fsSL "$B/examples/jsm/$f" -o "lib/three/examples/jsm/$f"
done
curl -fsSL https://cdn.jsdelivr.net/npm/cannon-es@0.20.0/dist/cannon-es.js -o lib/cannon-es.js
echo "Selesai. Jalankan: docker compose up -d  (buka http://localhost:8080)"
