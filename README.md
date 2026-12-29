# muse-talk（繁中 Fish Audio ＋ Canvas 2D FK 骨架版）

給 Muse 一張角色圖，做出一個可以跟角色語音聊天的 Space：角色在房間裡近距離站著，透過**純原生 HTML5 Canvas 2D 的 45 槽位階層式 FK 骨架系統**（零 PixiJS、零靜態情緒姿勢圖）即時表現呼吸、眨眼、髮尾／耳朵／尾巴擺動、10 種情緒、14 種身體動作與 22 組連續台詞手勢；搭配 **Fish Audio 雲端語音（`s3-pro`）**、**兩段串流回覆**與 **Moonshine 中文語音辨識**。（非官方專案）

本 repo 是 [nyosegawa/muse-talk](https://github.com/nyosegawa/muse-talk) 的繁體中文增強 fork，保留原作者標註與 Apache-2.0 授權。**本 repo 只包含通用程式碼與製作流程，不含任何個人角色圖層、背景、音檔、API key 或聲音模型 ID。**

## 核心特色

- **Canvas 2D 45 槽位 FK 骨架系統（33 核心必備＋12 選用配件）**
  - 純原生 Canvas 2D 矩陣變換（不依賴 PixiJS，不會觸發閉包打包錯誤或 `new Function()` 限制）。
  - **2.5D 前臂縱向景深透視（`armDepthL / armDepthR`）＋動態前景手臂圖層**：當手臂折至臉前或胸前時自動依前臂軸線透視縮短並鎖定手腕，讓手能自然碰到側髮、下巴、臉頰、嘴唇與領口，無手腕斷裂與不雅手位。
  - **10 種情緒**（`EMOTION_POSE`）、**14 種身體動作**（`ACTIONS`：`wave_hand`、`raise_both_hands`、`shy`、`nod`、`shake_head`、`point`、`shrug`、`bow`、`jump`、`stretch`、`cat_paw`、`proud`、`peek`、`head_tilt`）、**22 組多關鍵幀連續手勢**（`GESTURE_TRACKS`），並支援**語音時長同步伸縮（time-warp）**。
  - **22 條垂直網格睫毛變形**：閉眼（`︶`）與笑眼（`◠`）直接變形原始睫毛圖層，保留手繪／像素筆觸細節。
  - **自動去背＋樞紐計算工具**：`scripts/build-rig.py` 自動完成 `#FF00FF` 去背、1px despill、計算父子關節樞紐、輸出緊裁切 WebP 與 `rig-data.ts`。
- **Fish Audio Only 雲端語音＋安全連接器**
  - **不需安裝任何本地 TTS 模型**（無 1.7 GB 下載成本），失敗時該句自動退回純文字顯示。
  - 透過 Muse 的 **`custom.fish-audio` 安全連接器**（僅需 `tts:write` 權限）代理帶入認證；**`server/src/fish-voice.json` 不含 `apiKey` 欄位**，只存 `model`（`s3-pro`）與中／日 `referenceId`。
  - 支援 **兩段串流回覆**（先送第一句並平行啟動背景合成，邊播邊寫後續句子）與最多 4 句平行 TTS。
  - 預設台詞（戳、拖、待機、房間互動，共 33 句）首次觸發後自動快取為 `shared/voice/preset-{ja,zh}-<key>.mp3`；動態報時快取自動帶完整日期並清理舊檔。
  - 支援 **中日雙語朗讀切換**（日文唸 `spoken`；中文直接唸繁中字幕 `text`，支援中日混讀、`www` 不朗讀、獨立「草」唸 `くさ`）。
- **Moonshine 中文麥克風辨識**
  - 瀏覽器內建中文 ASR（`onnxruntime-web`，首次使用下載約 32 MB），簡體輸出自動轉繁體（`s2t.ts`）。
- **房間主頁與互動體驗**
  - 日／黃昏／夜 × 直式／橫式房間背景、可點擊家具熱點（窗、時鐘、書櫃、書桌、床）、時鐘牌與月曆面板、貼紙風側邊按鈕、手帳格紋面板。
  - 手機軟鍵盤彈起時鎖定背景與角色尺寸（只平移輸入框與對話泡泡）。
  - 多條獨立 session 對話＋自動摘要壓縮、跨 session 共用長期記憶、設定面板可編輯人設（靈魂），角色自己也能透過 `updateCharacter` 修改人設。
  - 資料庫只存 `sessions`／`turns`／`memories`／`settings` 四張表，**房間內不建排程或提醒**（排程統一交由 Muse 主聊天處理）。

## 怎麼用

把下面這段貼給你的 Muse（並附上角色參考圖）：

```text
Clone 這個 repo 到 /home/hatch/muse-talk（已存在就 pull），照 skills/muse-talk/SKILL.md 做一個跟角色聊天的 Space。
角色叫小葵，長相如附圖，個性親近自然，繁中字幕、Fish Audio 雙語朗讀。
```

Muse 會依序：
1. 說明會做哪些步驟（生成 10 張表情、33 核心＋選用配件 FK 圖層與房間背景、設定 `custom.fish-audio` 連接器、建立 Space 並實測一輪串流回覆）。
2. 每批生成好的素材先疊回母圖驗收（確認對位、去背與關節圓弧），通過後用 `scripts/build-rig.py` 匯出裁切 WebP 與 `rig-data.ts`。
3. 透過安全連接流程接上你的 Fish Audio key 與聲音 `reference_id`。
4. 執行 `python3 scripts/check-assets.py <space>` 與 build，完成測試後交付。

## 檔案結構

| 路徑 | 內容 |
|---|---|
| `skills/muse-talk/SKILL.md` | Muse 主流程說明 |
| `skills/muse-talk/references/live2d.md` | 45 槽位 Canvas 2D FK 拆層、Joint Cap 規範與 5 點品管表 |
| `skills/muse-talk/references/faces.md` | 10 張表情頭像生成與裁切流程 |
| `skills/muse-talk/references/voice.md` | Fish Audio `custom.fish-audio` 連接器與快取規則 |
| `skills/muse-talk/references/space.md` | Space 範本檔案對應、建置與驗收清單 |
| `skills/muse-talk/references/skin.md` | 房間外觀、熱點、除錯面板與 UI 設計規範 |
| `scripts/build-rig.py` | `#FF00FF` 去背、despill、自動算樞紐、匯出 WebP 與 `rig-data.ts` |
| `scripts/fish-reply.py` | Fish Audio 平行語音合成與中日混讀前處理 |
| `scripts/preset-voice.py` | 預設台詞語音快取與報時舊檔清理 |
| `scripts/faces.py` | 表情圖格線定位與裁切 |
| `scripts/check-assets.py` | build 前檢查必備素材是否齊全（支援 `optional` 群組） |
| `template/` | 純程式碼 Space 範本（`client/`、`server/`、`drizzle/`） |

## 授權

非官方專案，與 Meta 無關。程式碼採 Apache License 2.0（[LICENSE](LICENSE)），原作者 [nyosegawa](https://github.com/nyosegawa)（[@gyakuse](https://x.com/gyakuse)）。各第三方模型／服務授權（Moonshine、Fish Audio 等）請分別查閱其官方條款。jf open 粉圓字體由 Google Fonts 載入（Huninn，OFL）。
