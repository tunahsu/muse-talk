// The files of the Moonshine Chinese model, on Hugging Face at a fixed
// revision (MIT). Fetched files are checked and kept in the browser's
// cache by their hash. The ears hear Chinese only: the user talks to her
// in Chinese, whatever language she answers in.
import type { Files } from "./moonshine";

const ROOT =
  "https://huggingface.co/moonshine-ai/moonshine-voice-assets/resolve/e318117203f245fda2ca0142db6b8c057d86671c/model/";

type File = [name: string, size: number, sha256: string];

const MODEL: { folder: string; files: File[] } = {
  folder: "tiny-streaming-zh/quantized_26_11_07",
  files: [
      ["adapter.ort", 1318472, "84d1bed88310f5b6dd452203bcaffb765f017a7d06da8d84a898235ef5c90e12"],
      ["cross_kv.ort", 1288120, "22c2261f3120b766a91deceb4f32ca0bef0a8f2b181509ad0dc9fe6adbd0c23a"],
      ["decoder_kv.ort", 19717336, "5caf9e4e9eaa39b93122338bfbad2917630afc51293f6229b935ae7df28bed33"],
      ["encoder.ort", 7674856, "0dbb59314c6009aaa65a183933cb2178b88b814c77973b7275d9070ded3a1dbd"],
      ["frontend.model.ort", 27608, "d27a9c994b43fa6568121f502e8b99d511ffd0425d4090ffddcc82c9a5667971"],
      ["frontend.weights.ort", 2090728, "ac56e8ee7780e1f254ee26f2d9c9a3b3c6cfd2f6822cb3944924ae321f86dc50"],
      ["tokenizer.bin", 74587, "f172da002a818b9968d5c7a995cc7c51acf2168331ab5f914b5b0860ceab8236"],
  ],
};

const CACHE = "muse-talk-ears";

export async function fetchFiles(progress: (fraction: number) => void): Promise<Files> {
  const { folder, files } = MODEL;
  const total = files.reduce((sum, [, size]) => sum + size, 0);
  const cache = await caches.open(CACHE).catch(() => null); // some private windows have none
  let received = 0;
  const count = (bytes: number) => progress((received += bytes) / total);
  const out: Files = {};
  for (const [name, size, sha256] of files) {
    const key = `https://muse-talk.invalid/${sha256}`; // never fetched; names the content
    const kept = await cache?.match(key);
    if (kept) {
      out[name] = new Uint8Array(await kept.arrayBuffer());
      count(size);
      continue;
    }
    const bytes = await download(`${ROOT}${folder}/${name}`, size, count);
    if ((await digest(bytes)) !== sha256) throw new Error(`${name}: wrong hash`);
    out[name] = bytes;
    await cache?.put(key, new Response(bytes)).catch(() => {}); // a full disk only means another download
  }
  return out;
}

async function download(url: string, size: number, count: (bytes: number) => void) {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${url}: ${res.status}`);
  const bytes = new Uint8Array(size);
  const reader = res.body.getReader();
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > size) throw new Error(`${url}: longer than ${size} bytes`);
    bytes.set(value, at);
    at += value.length;
    count(value.length);
  }
  if (at !== size) throw new Error(`${url}: ${at} bytes, not ${size}`);
  return bytes;
}

async function digest(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}
