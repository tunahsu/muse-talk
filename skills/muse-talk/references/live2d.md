# Live2D-style layered rig（分層生成與動畫）

不是 Cubism moc3：母圖拆成全畫布像素對位的透明圖層，網頁用 transform＋鐘擺物理動起來。
目標效果：眨眼、呼吸、頭髮／耳朵／尾巴擺動、情緒表情與手臂姿勢一起換、講話嘴型、拖拉驚嚇、點她反應。

## 被否定的作法（不要重蹈）

- 表情臉貼到另一具身體上合成：頭身不同步，很可怕。
- 只有表情變化、身體不動：不夠。
- 程式 WebGL mesh 變形：詭異。
- 平鋪零件圖（parts sheet）再硬對位組裝：臉不像母圖、瘋狂破圖。
- 助手自己生的姿勢層未驗證就上：袖子斷裂、手臂漂浮。**每批先疊回母圖給使用者看，確認好看才組裝；生圖結果逐張驗，不合格只重生該張；不確定能對齊就盡早明說。**

## 1. 母圖（master）

- 3:4 直式（建議 1536×2048 或 1752×2336），角色全身 A-pose、置中、腳底基準線固定。
- 純色底：白底或洋紅 #FF00FF（角色有大量白色衣物時用洋紅）。
- 之後每一層都以母圖為 reference、同尺寸、同構圖生成。

## 2. 圖層清單（template 的 rig 檔名）

身體：`body`、`neck`、`arm_l`、`arm_r`、`shoulder_l`、`shoulder_r`（肩膀 cap，防姿勢切換接縫）
頭髮耳朵尾巴：`back_hair`、`front_hair`、`braid_l`、`braid_r`（或左右髮束）、`ear_l`、`ear_r`、`tail`、`hairclip`
臉（頭部放大裁切生成，貼回原座標）：`face`、`eyes_open`、`eyes_closed`、`eyes_happy`、
`brows_neutral`、`brows_angry`、`brows_sad`、`mouth_closed`、`mouth_small`、`mouth_wide`、`mouth_pout`、
`glasses`、`whiskers`（依角色增減；沒有的零件就生成一張全透明圖放在該路徑，或從 rig.tsx 移除該零件與 import）
情緒姿勢層（完整雙臂＋袖子到肩）：`pose_happy`、`pose_laugh`、`pose_shy`、`pose_surprised`、`pose_sad`、
`pose_angry`、`pose_thinking`（托腮）、`pose_troubled`、`pose_sleepy`、`pose_stretch`（待機伸懶腰）、
`pose_drag`（被拎起垂手）

沒有辮子／耳朵／尾巴的角色，把對應層換成該角色的擺動零件（髮束、蝴蝶結、圍巾…）或全透明，
並在 `rig.tsx` 的 PARTS 調整座標、pivot 與圖層序。

## 3. 生成 prompt 模板（每層一張）

```text
Using the reference image as the exact character, canvas, framing, scale and position:
draw ONLY the <part name> layer, in its original position on the same 3:4 canvas,
everything else solid <white / #FF00FF>. Do not crop, zoom, recenter, resize or move
the character. Same art style, line art and colors as the reference. No text, no shadow,
no extra objects. The part must include its complete shape including parts normally
hidden behind other layers (inpaint occluded areas).
```

姿勢層加：`both arms in <pose> pose, sleeves complete all the way to the shoulders,
same sleeve and hand size as the reference A-pose, hands in the character's usual gloves/hands`。
臉層用頭部正方形放大裁切當 reference 生成，再以原座標貼回全畫布。
可用 Muse 內建生圖，或請使用者用 Gemini／Nano Banana 3 照 prompt 生成後上傳（通常對位較準）。

## 4. 去背與驗收

1. 純色底 flood-fill 去背（保護白色衣物／眼白／牙齒），邊緣 unblend 去色邊，裁 bbox 輸出 webp，
   在 `rig.tsx` PARTS 記錄 cx/y/w/h 與鐘擺 pivot。
2. **封閉白洞檢查**：flood-fill 清不掉被髮絲圍住、不與外圍連通的白區（辮子扭結間、髮束分岔）。
   掃描「不透明且近白」的連通元件，深色底合成放大給使用者確認；修正是把該區補成髮絲陰影色
   （依原明暗漸層）或清透明，保持圖尺寸／bbox 不變。刻意的奶油色高光不要誤清。
3. **疊回母圖驗收**：全部圖層依序疊合，與母圖比對（覆蓋率、平均差異），臉必須像母圖；
   深色底檢查白邊；姿勢層量測袖子／手掌面積與 A-pose 一致（差異大就等比校準，繞肩膀縮放），
   否則切換時袖口大小跳動。肩膀 cap 層放在垂手／抱胸類姿勢下，舉手姿勢不放（避免鬼袖子）；
   姿勢成立後 cap 淡出避免雙袖口。
4. 每批給使用者看疊合圖，確認後才進下一批或組裝。

## 5. 動畫原則（rig.tsx 已實作，改參數時守住）

- **脖子不亂動**：頭、臉、眼鏡、頸、身體不做 transform；情緒靠眼皮／眉／嘴／姿勢層，思考用歪頭感的
  表情＋托腮姿勢，不要只把一隻手抬高。整體只有約 1–2px 呼吸起伏。
- 鐘擺：辮子／耳朵／尾巴各自 pivot 阻尼擺動，拖拉時受力甩動，放開彈簧回位。
- 情緒切換：姿勢層交叉淡化要短（眼部約 1 frame，避免雙影鬥雞眼），姿勢過渡 600–900ms 彈簧；
  手臂旋轉角度要小（大角度肩膀破圖），優先用姿勢層不用旋轉硬凹。
- 講話：嘴型依音量開合，動作綁**語音開始時間**（約提前 100ms），不要動作先做或講一半才動；
  待機回 neutral 閉嘴臉。
- 拖拉：整體平移（脖子鎖定）、驚嚇臉＋垂手姿勢、耳朵辮子尾巴受力；點頭／臉／身體不同反應；
  待機 24–42 秒隨機小動作＋預設台詞。預設台詞本地 mp3 照 `assets-required.json` 清單生成後隨 build 打包（repo 不附音檔），
  雲端首次觸發合成後快取（`preset-lines.json` 定義，`scripts/preset-voice.py` 生成）。

## 6. 房間背景

直式 9:16（1080×1920）＋橫式 16:9（1920×1080），日／黃昏／夜三種，各一張：
`day/evening/night-portrait.webp`、`day/evening/night-landscape.webp`，生成後放進
`client/src/skin/assets/`（repo 不附背景圖；路徑清單見 `assets-required.json`）。
人物近距離大特寫（約畫面高 80% 以上、腳在對話框後），但不遮可點擊家具與 UI；
背景輕微景深即可（模糊約 0.6–0.8px），不要散景到看不清家具。
熱點位置在 `scene.tsx` 對應背景家具座標，換背景要重新對位。
