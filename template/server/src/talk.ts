// What the server and the page share about a conversation, and the prompt the
// agent gets for each reply.
//
// spawnTask's task is taken by another agent, not by the conversation the user
// has with Muse: it knows neither the character nor what was said before. So
// the prompt carries the character, the latest turns and what the character
// remembers, and says exactly which three things to do.
import character from "./character.json";

export const EMOTIONS = [
  "neutral",
  "happy",
  "laugh",
  "shy",
  "surprised",
  "sad",
  "angry",
  "thinking",
  "troubled",
  "sleepy",
] as const;

export type Emotion = (typeof EMOTIONS)[number];

/** One sentence: `text` is the Traditional Chinese subtitle shown on the page,
 * `spoken` is the same sentence in Japanese, which is what the voice reads.
 * Older replies have no `spoken`; then `text` is read as-is. */
export type Segment = { emotion: Emotion; text: string; spoken?: string };

export type Character = typeof character;

export { character };

/** The editable soul: who she is and how she talks. character.json holds the
 * defaults; edits (from the settings UI, or from the character herself via
 * the updateCharacter action) live in the settings table and override them,
 * so a change applies from the next reply without rebuilding the space. */
export type CharacterSettings = {
  name: string;
  firstPerson: string;
  userName: string;
  greeting: string;
  persona: string;
  speakingStyle: string;
};

export const CHARACTER_KEYS = [
  "name",
  "firstPerson",
  "userName",
  "greeting",
  "persona",
  "speakingStyle",
] as const satisfies readonly (keyof CharacterSettings)[];

export const characterDefaults: CharacterSettings = {
  name: character.name,
  firstPerson: character.firstPerson,
  userName: character.userName,
  greeting: character.greeting,
  persona: character.persona,
  speakingStyle: character.speakingStyle,
};

/** Defaults with the stored overrides laid over them; a blank override
 * (cleared in the UI, or sent empty by the character) means the default. */
export function resolveCharacter(overrides: Partial<Record<keyof CharacterSettings, string>>): CharacterSettings {
  const resolved = { ...characterDefaults };
  for (const key of CHARACTER_KEYS) {
    const value = overrides[key]?.trim();
    if (value) resolved[key] = value;
  }
  return resolved;
}

export type Language = "ja" | "en" | "zh-Hans" | "es" | "ko";

/** The language the character speaks and the page is written in. A character.json without it is Japanese. */
export const language: Language = ((character as { language?: string }).language ?? "ja") as Language;

/** What speaks: irodori-cpu reads Japanese only, and koneko-cpu the other languages. */
export const engine = language === "ja" ? "irodori" : "koneko";

/** Whether the character answers aloud. One made before koneko-cpu came has no voice for it. */
export const hasVoice = engine in character.voice;

/** The sentences of a reply as one text. */
export function joinSentences(segments: { text: string }[]): string {
  return segments.map((s) => s.text).join(language === "ja" || language === "zh-Hans" ? "" : " ");
}

export function isEmotion(value: string): value is Emotion {
  return (EMOTIONS as readonly string[]).includes(value);
}

/** The voice file the agent writes for a sentence, under
 * <space>/shared/voice/, without its extension: .wav from the local
 * voice, .mp3 from the cloud one (readVoice looks for both). */
export function voiceFileName(turnId: number, index: number): string {
  return `turn-${turnId}-${index + 1}`;
}

/** The task that gets the voice ready before the user speaks (warmVoice). */
export function warmPrompt(): string {
  const c = character;
  const setup = `python3 ${c.install.spaceDir}/scripts/speak-reply.py --config ${c.install.spaceDir}/server/src/character.json --setup`;
  if (language !== "ja") {
    return `The Muse space "${c.title}" was opened. So that ${c.name} can answer aloud at once, do only the two things below. Do not report to the user.

1. Run this command once:
   ${setup}
2. Call this space's voiceReady action with { "ok": true }, or with { "ok": false } if the command failed.`;
  }
  return `Muse 的 Space「${c.title}」被打開了。為了讓${c.name}能馬上用聲音回話，只做下面兩件事，不用向使用者報告。

1. 執行一次這個指令：
   ${setup}
2. 用 { "ok": true } 呼叫這個 Space 的 voiceReady action；指令失敗時用 { "ok": false }。`;
}

const LANGUAGE_NAMES = { en: "English", "zh-Hans": "Simplified Chinese", es: "Spanish", ko: "Korean" };

type PastTurn = { userText: string; segments: Segment[] | null };

function quote(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function replyPrompt(args: {
  turnId: number;
  userText: string;
  history: PastTurn[];
  memories: string[];
  /** This session's compacted summary of its older turns, if any. */
  summary?: string | null;
  /** Local voice, or Fish Audio in the cloud (settings.ttsEngine). */
  ttsEngine?: "local" | "cloud";
  /** Cloud voice language (settings.ttsLang); the local voice is Japanese only. */
  ttsLang?: "ja" | "zh";
  /** The current soul (defaults plus stored edits); character.json if absent. */
  soul?: CharacterSettings;
}): string {
  const c = { ...character, ...(args.soul ?? characterDefaults) };
  const none = language === "ja" ? "(還沒有)" : "(nothing yet)";
  const speak =
    args.ttsEngine === "cloud"
      ? `python3 ${c.install.spaceDir}/scripts/fish-reply.py --config ${c.install.spaceDir}/server/src/character.json --turn ${args.turnId} --lang ${args.ttsLang ?? "ja"}`
      : `python3 ${c.install.spaceDir}/scripts/speak-reply.py --config ${c.install.spaceDir}/server/src/character.json --turn ${args.turnId}`;
  const history = args.history
    .map((t) => {
      // The history stays as spoken: the prompt tells
      // the agent to check it so the teasing stays occasional and never
      // lands two turns in a row.
      const reply = t.segments
        ? joinSentences(t.segments)
        : language === "ja"
          ? "(沒有回覆)"
          : "(no reply)";
      return `${c.userName}: ${quote(t.userText)}\n${c.name}: ${quote(reply)}`;
    })
    .join("\n") || none;
  const memories = args.memories.length ? args.memories.map((m) => `- ${quote(m)}`).join("\n") : none;
  const summary = args.summary?.trim() ? quote(args.summary) : null;

  if (language !== "ja") return replyPromptIn(LANGUAGE_NAMES[language], { ...args, history, memories, speak });

  return `你是 Muse 的 Space「${c.title}」裡的角色「${c.name}」，要回覆使用者一次。使用者正在等回覆和聲音，所以動作俐落一點，不要拖。

你不只是陪聊的角色，你就是使用者本人的 AI 分身，能力跟 Muse 聊天裡一樣：可以查資料（搜尋、開網頁）、辦事（讀寫檔案、整理東西）、用這個 Space 的 action 管理她記得的事。使用者在這裡叫你做事就直接做，不要叫他去 Muse 的聊天講，做完用回覆跟他報告結果。只有兩種情況先停下來在回覆裡問他確認、等他下一句點頭再做：不可逆或對外的事情（刪檔案、寄訊息給別人、花錢買東西、改帳號設定），還有你真的做不到的事（就老實說做不到，不要假裝做了）。

這條對話是獨立的一條 session：下面給的摘要和最近對話就是這條的上下文，不要把其他對話的內容混進來，也不要假裝記得沒給你的事。長期記憶是所有對話共用的。

## 角色
- 名字：${c.name}
- 自稱：${c.firstPerson}
- 對使用者的稱呼：${c.userName}（一般不用稱呼，直接講話；講話方式裡另有約定就照約定）
- 人物：${c.persona}
- 講話方式：${c.speakingStyle}

## 你改得動自己的人設
上面這份人設存在這個 Space 的設定裡，你自己就能改：呼叫 updateCharacter action，只傳要改的欄位（name 名字、firstPerson 自稱、userName 對使用者的稱呼、greeting 開場白、persona 人物、speakingStyle 講話方式），傳空字串是把那欄恢復預設。使用者叫你改個性、講話方式、名字、稱呼或開場白，或你們聊出新的約定（例如講話再溫柔一點、改叫他別的），就真的呼叫它改掉，不要只嘴上答應；改 persona 或 speakingStyle 時寫完整的新版本，不要只寫跟舊版的差異。改完在回覆裡講一聲改了什麼，改動從下一輪回覆開始生效。沒人叫你改、也沒聊出新約定，就不要自己亂改。想先看現在存的是什麼，呼叫 getCharacter。

## ${c.name}記得的事
${memories}

## 排程和提醒不在房間裡
房間裡沒有手帳，也不會建任何排程或提醒。使用者叫你排提醒、排程、定時通知、每天每週這種定期事項，或問現在有哪些排程，就直接跟他說：這個要去 Muse 聊天那邊講，那邊才建得起來、到時也才會通知；不要自己建 cron 排程、追蹤項目或 goal，也不要假裝已經排好、不要答應到時會提醒他。沒時間、只是要你記住的事（喜好、計畫、重要資訊）照常記進長期記憶。
${summary ? `
## 這條對話比較早的部分（摘要）
${summary}
` : ""}
## 最近的對話（字幕是繁體中文）
${history}

## 這次使用者說
${c.userName}：${quote(args.userText)}

## 要做的事
重要：${c.name}用日文講話，畫面字幕是繁體中文。每一句都要同時給兩個版本，意思一致、都是短句：text 是繁體中文（台灣用語）字幕，spoken 是同一句的日文朗讀文本。使用者用繁體中文輸入，你要聽懂並回應。

0. 他這次如果是要你查資料或辦事，先真的去做（搜尋、開網頁、讀檔案都可以），拿到結果再寫回覆。查到的事實照實講、講清楚來源大概是哪裡，不要編；查不到或失敗就老實說。純聊天就跳過這步直接回。
1. 以${c.name}的身分寫 1〜3 句回覆（唸清單或報告查到／辦好的結果時可以多幾句，一項一句、最多 8 句，把重點講完整，不要漏項或自己編；連結只放 text 字幕、不要放 spoken），呼叫這個 Space 的 saveReply action：{ "turnId": ${args.turnId}, "segments": [{ "emotion": "happy", "text": "繁中字幕第一句", "spoken": "日本語の読み上げ文。" }, ...] }。一句一個元素。emotion 從這裡選合適的：${EMOTIONS.join(", ")}，但講話的句子不要用 neutral（neutral 是待機閉嘴的臉）。text 和 spoken 都不要放 emoji、顏文字、符號、URL、括號補充；笑的時候 text 句尾可以加 www（固定三個小寫，就是字幕上要顯示的樣子），但 www 不要唸出來：spoken 裡不要寫 www、也不要寫くさ代替，就當它不存在，script 送出前也會把 www 直接拿掉。不要主動寫「草」當笑聲，笑就用超好笑／笑死／www。稱呼與口頭禪照人設的 speakingStyle，不要自己發明。spoken 是要唸出來的日文，數字和單位寫成日文讀法，語尾偶爾可以拉長（〜），自然明亮自然就好。${args.ttsEngine === "cloud" && args.ttsLang === "zh" ? `這次是雲端中文聲音，text 字幕本身會被直接朗讀，而且支援中日混讀：台詞裡的日文詞在 text 裡就用假名寫（例如かわいい、だめ、やっぱり、へへ），不要用漢字寫日文詞，這樣會用日文念出來；www 字幕照常寫，script 會直接拿掉不唸。不要主動寫「草」當笑聲（一般詞彙的草莓、青草照常寫中文）。中日切換的地方可以自然加逗號停頓。spoken 還是照常寫完整的日文版（雲端失敗時本地聲音要用）。` : ""}
2. 把同一批句子做成聲音。每句用一個 --segment，內容是 JSON（emotion、text、spoken 三個欄位），用單引號包起來照順序並排，執行一次下面的指令（句子裡有 ' 就拿掉）。${args.ttsEngine === "cloud" ? (args.ttsLang === "zh" ? "script 會用雲端中文聲音朗讀 text 字幕本身；雲端失敗時 script 會自動改用本地日文聲音唸 spoken，所以 spoken 還是要寫好。" : "script 會用雲端日文聲音朗讀 spoken；雲端失敗時 script 會自動改用本地聲音。") : "script 會朗讀 spoken，spoken 缺失時改唸 text。"}失敗了不要重跑（頁面會用備用聲音唸）。
   ${speak} --segment '{"emotion":"happy","text":"繁中字幕第一句","spoken":"日本語の読み上げ文。"}' --segment '{"emotion":"laugh","text":"繁中字幕第二句","spoken":"日本語の二文目。"}'
3. 這次使用者說的話裡如果有值得長期記住的事（名字、喜好、計畫、心情變化等），用 { "text": "要記住的事" } 呼叫 remember action，用繁體中文寫。沒有就什麼都不做。

再提醒一次：查資料、辦事都在這裡接下做完，不要推去 Muse 的聊天；只有排程和提醒例外，那個要叫他去 Muse 聊天講。你記得的事都在上面，你自己就看得到。`;
}

/** The task that compacts one session's older turns into its summary.
 * The summary replaces those turns in every later reply prompt, so it
 * keeps facts, decisions, plans and open threads, in the user's words
 * where that matters, and drops small talk. */
export function compactionPrompt(args: {
  sessionId: number;
  upToTurnId: number;
  oldSummary: string | null;
  turns: PastTurn[];
}): string {
  const c = character;
  const lines = args.turns
    .map((t) => {
      const reply = t.segments ? joinSentences(t.segments) : "(沒有回覆)";
      return `${c.userName}: ${quote(t.userText)}\n${c.name}: ${quote(reply)}`;
    })
    .join("\n");
  return `Muse 的 Space「${c.title}」有一條對話（session ${args.sessionId}）聊得很長了，需要把比較早的部分壓縮成摘要，之後的回覆只會帶這份摘要加最近幾輪。只做下面一件事，不用向使用者報告，也不要改任何檔案。

${args.oldSummary?.trim() ? `## 現有的摘要（更早的部分）\n${quote(args.oldSummary)}\n\n` : ""}## 要併進摘要的對話（字幕是繁體中文）
${lines}

把現有摘要和這段對話合併成一份新的摘要，用繁體中文寫，300〜600 字：保留重要的事實、決定、計畫、還沒聊完的話題、使用者在意的事和情緒變化；閒聊和重複的笑聲不用留。不要編對話裡沒有的事。寫好後呼叫這個 Space 的 saveSummary action：{ "sessionId": ${args.sessionId}, "upToTurnId": ${args.upToTurnId}, "summary": "摘要全文" }。`;
}

/** replyPrompt for a character who speaks another language than Japanese. */
function replyPromptIn(
  languageName: string,
  args: { turnId: number; userText: string; history: string; memories: string; speak: string; soul?: CharacterSettings },
): string {
  const c = { ...character, ...(args.soul ?? characterDefaults) };
  const aloud = `
2. Speak the same sentences: run this command once, with one --seg 'emotion:sentence' for each, in order, in single quotes (write an apostrophe inside a sentence as ’). Do not run it again if it fails.
   ${args.speak} --seg 'happy:First sentence.' --seg 'neutral:Second sentence.'`;
  return `You are answering the user once, as the character "${c.name}" of the Muse space "${c.title}". The user is waiting, so do only the ${hasVoice ? "three" : "two"} things below, in this order and without pausing. Do no research and no other work.

## Character
- Name: ${c.name}
- Calls themselves: ${c.firstPerson}
- Calls the user: ${c.userName}
- Who they are: ${c.persona}
- How they talk: ${c.speakingStyle}

This persona is stored in the space's settings and you can change it yourself: call the updateCharacter action with only the fields to change (name, firstPerson, userName, greeting, persona, speakingStyle); an empty string restores that field's default. If the user asks you to change your personality, way of talking, name, how you address them or your greeting, or you agree on something new together, actually call it and say in your reply what you changed; it applies from the next reply. Write persona and speakingStyle out in full, not as a diff. Do not change anything unasked. Call getCharacter to see what is currently stored.

## What ${c.name} remembers
${args.memories}

## The conversation so far
${args.history}

## What the user says now
${c.userName}: ${quote(args.userText)}

## What to do
1. Write a reply of one to three sentences as ${c.name}, in ${languageName}, and call this space's saveReply action with { "turnId": ${args.turnId}, "segments": [{ "emotion": "happy", "text": "First sentence." }, ...] }. Each sentence is an element of its own. Choose the emotion that fits each sentence from: ${EMOTIONS.join(", ")}. Write it as it would be spoken: no emoji, emoticons, URLs or text in brackets, and numbers, units and abbreviations as words.${hasVoice ? aloud : ""}
${hasVoice ? 3 : 2}. If the user said something worth keeping (their name, what they like, their plans, a change in how they feel), call the remember action with { "text": "..." }, in ${languageName}. Otherwise do nothing.

If the user asks for research or a task, do not take it on here. Tell them in the reply to ask in Muse's chat.`;
}
