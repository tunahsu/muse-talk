// The words on the page. She speaks Japanese (or Chinese, per the voice
// language setting); the page's words and the subtitles are Traditional
// Chinese, fixed.
import { character } from "../../../server/src/talk";

const name = character.name;

export const text = {
  idle: "可以聊天了",
  waiting: "思考中",
  speaking: "講話中",
  thinking: "思考中",

  talkTo: `跟${name}說點什麼`,
  talkToNamed: (n: string) => `跟${n}說點什麼`,
  listening: "聽你說",
  micStart: "用聲音說話",
  micStop: "停止用聲音說話",
  send: "送出",
  stopSpeaking: "讓她停下來",
  tapToHear: "點一下聽聲音",
  preparingEars: "準備聽你說話",

  log: "之前的對話",
  memory: "記得的事",
  settings: "設定",
  close: "關閉",
  noTurns: "還沒聊過天",
  noReply: "還沒有回覆",
  notDelivered: "沒有送到",
  replay: "再聽一次",
  stop: "停止",
  noMemories: `還沒記住任何事。聊著聊著，${name}會把重要的事記下來`,
  memoriesFailed: "讀不到。關掉再重新打開看看",
  forget: "讓她忘掉",
  sessions: "對話",
  newSession: "開新對話",
  renameSession: "改名",
  deleteSession: "刪掉這條",
  deleteSessionAsk: "真的刪掉",
  currentSession: "現在這條",
  turnCountUnit: "輪",
  summaryKept: "比較早的已經整理成摘要了",

  calendar: "日曆",
  delete: "刪除",
  roomWindow: "窗戶",
  roomClock: "時鐘",
  roomShelf: "書架",
  roomBed: "床",
  roomDesk: "書桌",
  prevMonth: "上個月",
  nextMonth: "下個月",

  voice: "用聲音回話",
  voiceNote: "關掉就只用文字回覆",
  ttsLang: "聲音語言",
  ttsLangNote: "中文會直接唸字幕，日文唸日文的台詞",
  langZh: "中文",
  langJa: "日文",
  roomTime: "房間的時間",
  roomTimeNote: "選「自動」會跟著現在的時間變",
  idleActions: "待機小動作",
  idleActionsNote: "沒理她的時候，她偶爾會伸懶腰、整理頭髮或講一句話",
  auto: "自動",
  day: "白天",
  evening: "傍晚",
  night: "夜晚",
  history: "對話紀錄",
  historyNote: `只清目前這條對話，其他對話和${name}記得的事都留著`,
  clear: "清除這條紀錄",
  clearAll: "全部清掉",
  cancel: "取消",

  soul: "人設（靈魂）",
  soulNote: "她是誰、怎麼講話都寫在這裡，改完下一句回覆就生效。對話中叫她改，她也會自己改這裡。欄位清空存檔會恢復預設",
  soulName: "名字",
  soulFirstPerson: "自稱",
  soulUserName: "對你的稱呼",
  soulGreeting: "開場白",
  soulPersona: "人物（她是誰）",
  soulSpeakingStyle: "講話方式",
  soulSave: "存人設",
  soulSaved: "存好了，下一句就照新的來",
  soulReset: "恢復預設人設",
  soulResetAsk: "真的恢復預設",
  soulFailed: "人設讀不到，關掉再打開看看",
  soulSaveFailed: "存不起來，再試一次",

  loadFailed: "對話讀不到",
  sendFailed: "送不出去",
  noAnswer: "回覆沒有來，再說一次看看",
  micRefused: "麥克風不能用，用打字的吧",
  earsFailed: "聽你說話的準備失敗了",
};
/** A message with the technical reason after it. */
export function withReason(message: string, reason: string): string {
  return `${message}(${reason})`;
}
