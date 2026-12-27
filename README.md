# muse-talk-zhtw（繁中增強 fork）

給 Muse 一張角色圖，做出一個可以跟角色語音聊天的 Space：角色在房間裡近距離站著，會眨眼、呼吸、擺動頭髮與尾巴，依每句回覆的情緒換表情與手臂姿勢，被點、被拖拉、待機時都有反應與預設台詞。（非官方專案）

本 repo 是 [nyosegawa/muse-talk](https://github.com/nyosegawa/muse-talk) 的繁體中文增強 fork，保留原作者標註與 Apache-2.0 授權。原版支援英文、日文、簡體中文、韓文、西班牙文，**不支援繁體中文**；這個 fork 就是為了繁中使用者做的完整版。

## 功能

- **繁中字幕＋日文朗讀**：每句回覆帶 `{emotion, text, spoken}`，`text` 是繁中字幕，`spoken` 是日文朗讀文本，兩者分開生成。
- **Live2D 風分層角色（2.5D rig）**：母圖拆成約 38 層（前後髮、辮子、耳朵、尾巴、眼眉嘴、身體、手臂、情緒姿勢層等），全畫布像素對位；眨眼、呼吸、鐘擺物理（辮子／耳朵／尾巴）、情緒表情＋手臂姿勢一起換、講話嘴型與音量同步、動作在語音開始時觸發。不是 Cubism moc3，是網頁原生分層動畫。
- **房間主頁**：日／黃昏／夜背景（直式＋橫式）、可點擊家具熱點（窗、時鐘、書櫃、書桌、床，星星提示＋紙膠帶名牌）、貓耳時鐘牌顯示時間日期、貼紙風側邊按鈕、格紋手帳風面板、jf open 粉圓圓體。
- **互動**：點頭／戳臉／點身體不同反應與台詞、拖拉角色（驚嚇表情＋垂手貓咪被拎起姿勢＋放開彈簧落下）、連點反應、待機 24–42 秒隨機伸懶腰／整理頭髮／打哈欠／哼歌，都有預設語音（本地音檔照流程生成後隨 build 打包、雲端首次合成後快取）。
- **多 session 對話**：新增／切換／改名／刪除對話，每條 session 獨立紀錄與自動摘要壓縮（長對話把早期部分壓成摘要存回 DB）；長期記憶跨 session 共用。
- **記憶**：角色會記住使用者說的事（`remember`／`forget`／`listMemories`），面板可看可刪。
- **人設（靈魂）設定**：設定面板最下面收合區可看可改（名字、自稱、稱呼、開場白、人物、講話方式）；角色自己也能在對話中用 `updateCharacter` 改自己的人設。預設值在 `server/src/character.json`，改動存 DB settings。
- **語音雙引擎切換**：
  - 本地：irodori-cpu（日文，描述設計或錄音克隆的聲音，VM 內 CPU 合成，無網路成本）。
  - 雲端：Fish Audio（`s3-pro`），中／日文聲音模型可切換，支援中日混讀（假名詞用日文念、`www` 不朗讀、範例調侃詞換假名念）。雲端失敗自動退回本地並提示。
  - 設定面板切換 本地／雲端、中文／日文，存 DB，下輪生效。
- **中文語音辨識**：Moonshine 中文模型（首次下載約 32 MB），簡體結果自動轉繁體顯示，與朗讀語言無關。
- **手機鍵盤不縮放場景**：鍵盤彈起時背景與人物鎖定，只移動輸入框與對話泡泡。
- 資料庫只存 `sessions`／`turns`／`memories`／`settings` 四張表。**沒有手帳／待辦／提醒／排程實作**：房間裡不建排程，排程請在 Muse 主聊天交代（派工子代理沒有聊天歸屬，建排程會被擋，這是實測結論）。

## 怎麼用

把這段丟給你的 Muse（附上角色圖）：

```text
Clone 這個 repo（已存在就 pull），照 skills/muse-talk/SKILL.md 做一個跟角色聊天的 Space。
角色叫小葵，長相如附圖，個性親近自然，繁中字幕、日文朗讀。
```

Muse 會依 skill 流程：確認要安裝的東西（本地語音引擎約 1.7 GB）、生成表情與 Live2D 分層素材給你驗收、設計聲音讓你挑、建 Space、實測一輪回覆再交給你。素材生成可用 Muse 內建生圖，也可由你用 Gemini／Nano Banana 3 照 skill 裡的 prompt 包生成後上傳——**每一批都要疊回母圖驗對位，合格才組裝**。

**本 repo 只有文字檔，不含任何角色素材**（表情、Live2D 圖層、房間背景、預設台詞音檔、聲音檔都不在 repo 裡）。照 skill 流程為你的角色生成、驗收後，依 `template/client/assets-required.json` 清單放進指定路徑；build 前會檢查缺檔並列出要生成什麼，缺了不給 build。

之後可以這樣交代：「背景換海邊」「重做害羞的表情」「記住我生日是 5 月 3 日」「把個性改溫柔一點」（她自己會改人設）。

## Live2D 分層生成（重點）

完整流程在 [skills/muse-talk/references/live2d.md](skills/muse-talk/references/live2d.md)，原則摘要：

1. **母圖鎖定**：3:4 直式、角色全身 A-pose、純色底（白或洋紅 #FF00FF），之後每一層都以母圖為 reference、同尺寸同構圖生成。
2. **全畫布像素對位**：每層只畫該零件、其餘透明／純色底，不裁切、不縮放、不置中。平鋪零件圖（parts sheet）再硬對位會臉不像又破圖，不要用。
3. **臉部放大裁切**：臉層用頭部放大裁切生成再貼回原座標，保臉部像母圖。
4. **姿勢層含完整袖子到肩膀**：情緒手臂姿勢每張都要袖口接肩完整，量測袖子／手掌面積與 A-pose 一致（±幾 % 內，必要時等比校準），肩膀加 cap 層防接縫。
5. **去背注意封閉白洞**：白底 flood-fill 清不掉被髮絲圍住的封閉白區（辮子扭結間），要掃描封閉近白連通元件，補髮絲陰影色或清透明；奶油色高光是刻意的，不要誤清。
6. **驗收**：每批疊回母圖算差異、深色底檢查白邊，給使用者看過確認才組裝；不合格只重生該張。
7. **動畫原則**：脖子不亂動（頭臉頸身體不變形，靠眼皮／眉／嘴／姿勢層表現情緒）、不用程式 mesh 變形、不用把表情臉貼到另一具身體上、情緒切換交叉淡化要短（避免雙影鬥雞眼）、動作綁語音開始時間。

## Fish Audio 設定（雲端語音，選用）

1. 到 [fish.audio](https://fish.audio) 註冊、儲值，取得 API key，挑中／日文聲音模型，記下模型頁的 reference_id。
2. 把 key 與 reference_id 填進 Space 的 `server/src/fish-voice.json`（範例見 `fish-voice.example.json`）。**key 只放 server 設定，不要進 client、不要貼進公開 repo、不要在聊天裡傳**；用 Muse 的安全輸入方式給它。
3. 設定面板切到雲端，選中文或日文。`scripts/fish-reply.py` 負責合成（POST `https://api.fish.audio/v1/tts`，model `s3-pro`，mp3），失敗自動退本地。
4. 換聲音模型後，舊的預設台詞雲端快取要清掉，首次觸發會用新聲音合成。

本地語音不需 key：irodori-cpu 由 skill 流程安裝（約 1.7 GB），聲音用描述設計或本人錄音，**不要未經同意模仿真人聲音**。

## 語言切換說明

- `character.json` 的 `language` 固定 `ja`（本地引擎是 irodori-cpu 日文），UI 文字已改繁中。
- 字幕永遠繁中；朗讀：本地＝日文 `spoken`，雲端中文＝直接念繁中字幕（假名詞混讀），雲端日文＝念 `spoken`。
- `www` 只顯示不朗讀；真的寫「草」才念くさ（草莓、青草等一般詞彙不受影響）。
- 麥克風辨識固定中文（Moonshine zh），與朗讀語言無關。

## 架構

```text
頁面 ──talk──▶ spawnTask ──▶ Muse 子代理（以角色身分寫回覆，可查資料／辦事／記記憶／改人設）
  ▲                            │ 1. saveReply：每句 {emotion, text 繁中字幕, spoken 日文}
  │                            │ 2. speak-reply.py（本地 irodori）或 fish-reply.py（雲端 Fish）
  │                            │    產出 shared/voice/turn-<id>-<n>.wav|mp3
  └── polling ◀────────────────┘
      依情緒換表情＋姿勢，逐句播語音，動作綁語音開始
```

| 路徑 | 內容 |
|---|---|
| `skills/muse-talk/` | Muse 讀的 skill；`references/` 分 Live2D、表情、語音、Space、房間外觀 |
| `template/` | Space 範本（client／server／drizzle），純程式碼、無素材。`client/src/core/` 對話語音麥克風，`client/src/skin/` 房間與 rig；`client/assets-required.json` 是要生成的素材清單與指定路徑 |
| `scripts/speak-reply.py` | 本地語音合成（含 `--segment` 字幕／朗讀分離） |
| `scripts/fish-reply.py` | Fish Audio 雲端合成＋中日混讀處理 |
| `scripts/preset-voice.py` | 預設台詞語音生成／快取 |
| `scripts/faces.py` | 表情圖裁切（格線讀座標） |
| `scripts/fetch-chibi.py`／`fetch-koneko.py` | 備用聲音／其他語言引擎下載 |
| `scripts/check-assets.py` | build 前檢查生成的素材是否齊全，缺檔列出清單與生成方式 |

注意：公開分享連結的複製版調不到你的 Muse 子代理與本地語音，別人打開只能看畫面；要給別人用請用邀請協作者（吃你的額度、同一份記憶），或改接外部 AI API。

## 與原 repo 的差異

繁中字幕／日文朗讀分離、Live2D 分層 rig 與情緒姿勢層、房間主頁與可點擊家具、拖拉／點她／待機互動與預設台詞、多 session 與摘要壓縮、人設 UI 與角色自改、Fish Audio 雲端中日切換與混讀、中文麥克風辨識、粉圓字體、鍵盤場景鎖定。原版的多語言（英／簡中／韓／西）流程保留在 skill 與 scripts 中。

## 授權

非官方專案，與 Meta 無關。程式碼 Apache License 2.0（[LICENSE](LICENSE)），原作者 [nyosegawa](https://github.com/nyosegawa)（[@gyakuse](https://x.com/gyakuse)）。模型各自授權：irodori-cpu（Irodori-TTS）、koneko-cpu（Kitten-TTS 2）、chibi-tts、chibi-asr、Moonshine、Fish Audio 聲音模型；商用條件請查各模型頁。jf open 粉圓字體由 Google Fonts 載入（Huninn，OFL）。
