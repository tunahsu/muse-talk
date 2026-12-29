# Voice Setup（Fish Audio Only ＋ Moonshine 中文辨識）

本版全面採用 **Fish Audio 雲端語音（`model: "s3-pro"`）**，**不需安裝任何本地 TTS 引擎**（無 1.7 GB 下載成本、無本地備用模型）。Fish 失敗或尚未連接時，該句自動退回純文字顯示。

---

## 1. 連接 Fish Audio（使用安全連接器，嚴禁把 key 寫進檔案）

1. 使用者到 [fish.audio](https://fish.audio) 註冊、儲值並建立 API key（只需 **`tts:write`** 權限，不需 `billing:read`）。
2. 在 Fish Audio 挑選日文與中文聲音模型，複製網址尾端的 `reference_id`。
3. 透過 Muse 的 **`custom.fish-audio` 安全連接器**完成 API key 綁定：
   - **禁止**把 API key 貼在聊天中。
   - **禁止**把 API key 寫進 `fish-voice.json`、任何原始碼、env 檔或公開 repo。
   - 執行時 `scripts/fish-reply.py` 會呼叫 `dynamic_credentials.add_surrogate_to_request(..., "custom.fish-audio", allowed_hosts=["api.fish.audio"])`，停用 redirect，由 runtime 在送往 `api.fish.audio` 時自動置換真 key。

## 2. 填寫 `<space>/server/src/fish-voice.json`

從 `template/server/src/fish-voice.example.json` 複製後只填聲音 ID（**不要加 `apiKey` 欄位**）：

```json
{
  "model": "s3-pro",
  "referenceIdJa": "<你的日文聲音 reference_id>",
  "referenceIdZh": "<你的中文聲音 reference_id>"
}
```

> 若某個語言暫時只有一個聲音，兩個欄位可先填同一個 ID 或由設定面板切換。

---

## 3. 回覆語音與兩段串流（`scripts/fish-reply.py`）

- 支援 **兩段串流回覆**：
  1. Agent 先寫第一句並平行呼叫 `saveReply(done: false)`＋背景執行 `fish-reply.py --segment '<第一句>'`。
  2. 接著撰寫剩餘句子並平行呼叫 `saveReply(done: true)`＋背景執行 `fish-reply.py --start 2 --segment ...`。
- 最多同時平行合成 4 句（`ThreadPoolExecutor`），每完成一句立刻原子寫入 `<space>/shared/voice/turn-<id>-<n>.mp3`（含 ID3 / frame sync MP3 檔頭驗證與 1 次重試）。
- 必須帶 `User-Agent: curl/8.0`（實測不帶 User-Agent 會卡到 timeout）。
- **朗讀前處理（`spoken_text()` / `mixed_zh_text()`）**：
  - `lang=ja`：唸 `spoken` 日文台詞（缺失時退回 `text`）。
  - `lang=zh`：直接唸繁中字幕 `text`；句內的日文詞寫成假名即可在同一次請求中日混讀，並於中日邊界自動補上 `、` 停頓。
  - `www`（含 `w` / `ww` / `wwww` / `ｗｗｗ`）僅在字幕顯示，**完全不朗讀**。
  - 獨立成詞的「草」唸作 `くさ`（草莓、青草等一般詞彙不受影響）。
  - 若你的角色有特定口癖需要強制日文／假名讀法，可自行在 `scripts/fish-reply.py` 的 `spoken_text()` 補充規則。

---

## 4. 預設台詞快取與報時清理（`scripts/preset-voice.py`）

- `client/src/core/preset-lines.json` 定義 33 句互動／待機／房間短句。
- **不需事先打包音檔**：頁面開啟時會自動檢查缺少的 `preset-<lang>-<key>.mp3`，每次最多 8 句批次呼叫 `requestPresetVoices`，背景由 `preset-voice.py` 合成並永久快取於 `<space>/shared/voice/`。
- 若更換了 Fish Audio 聲音模型 ID，請手動刪除舊的 `<space>/shared/voice/preset-<lang>-*.mp3`，下次開啟或觸發時會自動用新聲音重建快取。
- **動態報時**：`room-clock-YYYYMMDD-HHMM` 帶完整日期與時間，每次合成或重用時會自動刪除舊的 `preset-*-room-clock-*.mp3`，確保不會唸出舊日期也不會堆積檔案。

---

## 5. 麥克風語音辨識（Moonshine 中文）

- 瀏覽器內建 Moonshine 中文模型（`tiny-streaming-zh/quantized_26_11_07`，透過 `onnxruntime-web` 執行，首次點擊麥克風下載約 32 MB 並快取於瀏覽器）。
- 與朗讀語言設定獨立；辨識出的簡體中文經 `client/src/core/s2t.ts` 自動轉為繁體後顯示與送出。
- 桌面版 iframe 若無麥克風權限，按鈕會自動隱藏（`micSupport().usable`）。
