// Client bundle for the space, plus the ears worker.
//
// buildClient() is the SDK's own build of the page (one JS bundle). The ears
// worker is bundled separately afterwards into dist/assets/ears.worker.data:
// the staged client must contain exactly one JS bundle, so the worker ships as
// a data file that the page fetches and starts from a Blob URL.
//
// The ears are always the Moonshine worker hearing Chinese (zh-Hans), even
// though the character speaks Japanese (character.json language=ja): the user
// talks to her in Chinese, and the Japanese chibi-asr ears could not recognize
// it. Moonshine runs on ONNX Runtime, whose wasm goes beside the worker,
// compressed, as ears.wasm.data.
import { readFile, writeFile, stat } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { buildClient } from "@hatch/space-sdk/build";

// Generated assets (faces, rig layers, backgrounds, preset audio) are not
// in the repository: the skill generates them for this character and places
// them at the paths in assets-required.json. Refuse to build while any are
// missing, listing exactly what to generate (see scripts/check-assets.py).
{
  const manifest = JSON.parse(await readFile(`${import.meta.dir}/assets-required.json`, "utf8"));
  const missing = [];
  for (const group of manifest.groups) {
    for (const rel of group.files) {
      const path = `${import.meta.dir}/../${rel}`;
      const ok = await stat(path).then((st) => st.size > 0, () => false);
      if (!ok) missing.push(`[${group.name}] ${rel} — ${group.how}`);
    }
  }
  if (missing.length) {
    throw new Error(
      `missing ${missing.length} generated assets (none ship with the repo; generate and place them first):\n` +
        missing.join("\n"),
    );
  }
}

await buildClient();

const wasmBase64 = {
  name: "wasm-base64",
  setup(build) {
    build.onLoad({ filter: /\.wasm$/ }, async (args) => ({
      contents: `export default ${JSON.stringify((await readFile(args.path)).toString("base64"))};`,
      loader: "js",
    }));
  },
};

const workers = await Bun.build({
  entrypoints: [`${import.meta.dir}/src/core/ears.moonshine.worker.ts`],
  outdir: `${import.meta.dir}/dist/assets`,
  target: "browser",
  minify: true,
  naming: { entry: "ears.worker.data", asset: "[name]-[hash].[ext]", chunk: "[name]-[hash].[ext]" },
  plugins: [wasmBase64],
});
if (!workers.success) {
  for (const log of workers.logs) console.error(log.message);
  throw new Error("ears worker bundle failed");
}
const wasm = `${import.meta.dir}/../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm`;
await writeFile(`${import.meta.dir}/dist/assets/ears.wasm.data`, gzipSync(await readFile(wasm), { level: 9 }));
