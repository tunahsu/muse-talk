# Canvas 2D 45-Slot FK Skeletal Rig（拆層、品管與自動建置）

本版採用**純原生 HTML5 Canvas 2D 階層式關節旋轉系統（Forward Kinematics）**，不需 PixiJS、也不需為每種情緒生靜態手臂姿勢圖。角色母圖拆為全畫布像素對位的透明圖層後，交由 `scripts/build-rig.py` 自動去背、算樞紐、裁切 WebP 並生成 `rig-data.ts`。

## 為什麼不用舊版靜態姿勢層 / Mesh 變形 / 平鋪零件圖？
- **平鋪零件圖（parts sheet）再硬對位**：臉會走樣、比例錯位。
- **把臉貼到另一具身體上**：頭身接縫明顯、動作僵硬。
- **單純 (x, y) 平移**：旋轉時關節脫臼、看起來像紙片人。
- **正確做法**：所有圖層在**同尺寸全畫布**上以母圖為 reference 生成（純洋紅底 `#FF00FF`），保留關節圓弧包覆（Joint Cap），由 `engine.ts` 做 FK 連鎖旋轉＋`armDepth` 2.5D 縱向透視縮短＋動態前景手臂通道。

---

## 1. 母圖規範（Master Image）

- **比例與解析度**：3:4 直式（建議 `1728×2304` 或同比例）。
- **站姿**：全身正面 **A-pose**（雙臂自然微張離身、手掌清楚可見、雙腿微開、不遮擋腰側與胸口），置中、腳底基準線固定。
- **背景**：純淨無漸層洋紅色 **`#FF00FF`**（避免白色衣服／皮膚在去背時被誤刪）。
- 之後**每一層**都必須以母圖為 reference，保持 100% 相同尺寸、位置與比例。

---

## 2. 圖層清單（33 核心必備＋12 選用配件）

### 核心必備（33 層）
- **軀幹與頭部**：`torso`、`head_base`
- **手臂（每側 3 段）**：`arm_upper_R`、`arm_upper_L`、`arm_lower_R`、`arm_lower_L`、`hand_R`、`hand_L`
- **腿腳（每側 3 段）**：`leg_thigh_R`、`leg_thigh_L`、`leg_calf_R`、`leg_calf_L`、`foot_R`、`foot_L`
- **頭髮**：`hair_back`、`hair_side_R`、`hair_side_L`、`hair_bangs`
- **五官**：`blush_R`、`blush_L`、`nose`、`eye_base_R`、`eye_base_L`、`eye_iris_R`、`eye_iris_L`、`eyelash_R`、`eyelash_L`、`eyelid_crease_R`、`eyelid_crease_L`、`mouth_closed`、`mouth_open`、`eyebrow_R`、`eyebrow_L`

### 選用配件（12 層，角色沒有就跳過，`build-rig.py` 與 `engine.ts` 會自動略過）
`tail`、`ear_R`、`ear_L`、`hair_ribbon_R`、`hair_ribbon_L`、`earrings_L`、`plush_bear`（腰側小吊飾）、`mouth_fangs`（張嘴露出的虎牙）、`hairclip`、`glasses`、`whiskers_R`、`whiskers_L`

> `R` = 角色右手／右側（畫面**左側**）；`L` = 角色左手／左側（畫面**右側**）。

---

## 3. 生成 Prompt 模板（每層一張）

```text
Using the reference image as the exact character, canvas, framing, scale and position:
draw ONLY the <part name> layer, in its original position on the same 3:4 canvas,
everything else solid pure magenta #FF00FF (255, 0, 255). Do not crop, zoom, recenter,
resize or move the character. Same art style, line art and colors as the reference.
No text, no shadow, no outer glow, no anti-aliased pink halo.
Inpaint occluded areas completely behind overlapping parts.
```

特殊圖層補充要求：
- **四肢關節（Joint Cap）**：`arm_upper`、`arm_lower`、`hand`、`leg_thigh`、`leg_calf`、`foot` 連接處必須畫出**圓弧凸出包覆區**並與相鄰零件重疊，禁止平切斷面。
- **`torso`**：脖子需向上多延伸約 15% 以便被 `head_base` 蓋住不露縫；被手臂／頭髮遮住的腋下、腰側與裙底需自然補繪。
- **`hair_back`**：被脖子與身體遮住的內側髮絲需自然連貫，禁止空洞或斷裂。
- **`head_base`**：抹除五官後的膚色必須平滑無殘影。
- **`ear_R` / `ear_L`（若有）**：耳根底部需向頭皮內多延伸一段並渲染於 `hair_back` 下方，確保旋轉 ±16° 時不露空隙或鋸齒。

---

## 4. 5 點品管表（每批必驗）

| 檢查項目 | 合格標準 |
|---|---|
| 1. 座標與比例對位 | 與母圖 1:1 疊加後 100% 重合，無偏移、縮放或自動置中 |
| 2. 補繪合理性 | 脖子夠長、腋下／腰側／後髮內側自然連貫、臉底平滑 |
| 3. 關節圓弧（Joint Cap） | 四肢每一處連接點皆有圓弧重疊區，非平切 |
| 4. 零件純淨度 | 只含指定單一零件，無碎屑、多餘五官或未清乾淨的髮絲 |
| 5. 去背底色與邊緣 | 背景為純淨 `#FF00FF`，邊緣銳利無外發光、半透明黑影或毛邊 |

> 不合格的圖層**只重抽該張**（附上母圖＋失敗圖＋英文修正指令），勿將破圖直接放進組裝。

---

## 5. 一鍵去背、算樞紐與匯出（`scripts/build-rig.py`）

將通過 QA 的全畫布 `#FF00FF` PNG 圖層放進 `<live2d-source>/`（建議一併放 `master_1728x2304.png`），執行：

```sh
python3 /home/hatch/muse-talk/scripts/build-rig.py \
  --input <live2d-source> \
  --out-space <space>
```

自動產出：
1. `<live2d-source>/rig/*.png` — 去背＋1px magenta despill 後的透明全畫布 PNG。
2. `<live2d-source>/rig-skeleton.json` — 自動依父子遮罩交集質心計算關節樞紐與 crop。
3. `<live2d-source>/debug-skeleton.png` — 母圖＋黃色骨骼線＋紅色樞紐點檢視圖（務必打開檢查肩、肘、腕、髖、膝、踝是否在正確位置！）。
4. `<space>/client/src/skin/assets/rig/*.webp` — 緊裁切（`+4px` 邊距）透明 WebP。
5. `<space>/client/src/skin/rig-data.ts` — 自動生成只 import 實際存在圖層的 TS 檔（型別為 `Partial<Record<PartName, PartDef>>`）。

---

## 6. 引擎進階調整項（`client/src/skin/engine.ts`）

所有角色通用值皆已預設安全，只有特殊服裝／造型時才需調整：

- **`CUFF_CLIP_POLY` / `SLEEVE_ONLY_CLIP_POLY`**（預設 `{}`）：若角色有蓬蓬袖＋蕾絲袖口，手臂彎成 L 型時可能穿模，可填入袖口多邊形座標，讓引擎自動在 `arm_lower` 與 `hand` 之間疊上袖口遮罩（折超過 105°–122° 時平滑淡出）。
- **`HAIR_SIDE_CLIP_POLY` / `BRAID_ROOT_CAP_POLY`**（預設 `{}` / `[]`）：若角色有長辮子／長側髮且上半部與瀏海重疊，可將 `hair_side_R/L` 裁切到根部以下，並把 `hair_back` 髮根蓋回接縫上方，避免晃動時雙影露出。
- **`PAW_BACK_ENABLED`**（預設 `false`）：一般人手／手套維持 `false`（保留 3D 手腕寬度透視縮放）；若角色戴毛絨貓掌肉球手套且希望轉手背時自動上色，設為 `true` 並於 `buildPawBackCanvas()` 調整 RGB 調色盤。
- **`EAR_ANGLE_MIN` / `EAR_ANGLE_MAX`**（預設 `-16` / `16`）：限制獸耳旋轉範圍防止露縫，垂耳時會自動微縮入頭皮。
- **`armDepthL` / `armDepthR`**（`0.55..1.0`）：2.5D 前臂縱向景深通道，讓 `braid`、`think`、`cheeks`、`shush`、`heartbeat`、`clasp`、`yawn`、`peek`、`cat_paw` 等接觸動作精準貼合。

> **除錯方式**：打開 Space 左側的「骨架」按鈕即可拉動 27 個關節滑桿（含 `armDepthL/R` 與 `handTurnL/R`）並直接觸發全部 14 個動作測試。
