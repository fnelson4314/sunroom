// Builds public/viewer/three-viewer.js: three.js r186 + postprocessing + N8AO
// as ONE classic script that sets window.THREE and window.VIEWER_FX.
//
// The 3D viewer runs scene.html, a classic script written against a global
// THREE. r186 ships ES modules only, and a module script runs AFTER the inline
// classic one, so the viewer could not just import it. SceneViewer inlines this
// file into the srcDoc in place of the r128 tag. The AI composite never sees it:
// it stays on r128 (server.js serves vendor-three.min.js).
//
// Run after changing any of those three versions:  node scripts/build-viewer-three.mjs
import { build } from "esbuild";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const APP = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(APP, "public/viewer/three-viewer.js");
mkdirSync(dirname(out), { recursive: true });

await build({
  stdin: {
    contents: `
      import * as THREE from "three";
      import { EffectComposer, RenderPass, EffectPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode } from "postprocessing";
      import { N8AOPostPass } from "n8ao";
      // scene.html's colours were all tuned on r128, which read a hex as LINEAR.
      // r152+ reads it as sRGB unless this is off, and every material would shift.
      THREE.ColorManagement.enabled = false;
      window.THREE = THREE;
      window.VIEWER_FX = { EffectComposer, RenderPass, EffectPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode, N8AOPostPass };
    `,
    resolveDir: APP,
    loader: "js",
  },
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
  legalComments: "none",
  outfile: out,
});
console.log("wrote", out);
