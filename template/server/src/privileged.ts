// What runs behind the space, in the privileged handler.
//
// The agent synthesizes each sentence's voice with Fish Audio in its own
// VM (scripts/fish-reply.py) and writes MP3 files to <space>/shared/voice/;
// readVoice hands them to the page. Preset lines are cached the same way
// as preset-<lang>-<key>.mp3.
//
// The schemas are written inside each contract: the build copies the text of
// the contract definitions alone, so a schema kept in a variable outside them
// is not found.
import { definePrivilegedContracts, definePrivilegedHandlers, z } from "@hatch/space-sdk";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const contracts = definePrivilegedContracts({
  readVoice: {
    request: z.object({ name: z.string().regex(/^(turn-\d+-\d+|preset-(ja|zh)-[a-z0-9-]+)$/) }),
    response: z.object({
      found: z.boolean(),
      audio: z.string(),
      format: z.enum(["mp3"]).nullable(),
    }),
    timeoutMs: 20_000,
  },
});

function voiceDir(): string {
  return join(process.cwd(), "shared", "voice");
}

export const handlers = definePrivilegedHandlers(contracts, {
  async readVoice({ name }) {
    // Fish Audio writes <name>.mp3, under another name first and renamed,
    // so a file that exists is complete. No file yet (still synthesizing,
    // or synthesis failed) is found=false; the page shows text then.
    const path = join(voiceDir(), `${name}.mp3`);
    if (existsSync(path)) {
      return { found: true, audio: readFileSync(path).toString("base64"), format: "mp3" as const };
    }
    return { found: false, audio: "", format: null };
  },
});
