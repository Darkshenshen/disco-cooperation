# Disco 素材来源与许可（Teammode 1.3.1）

本次依据用户提供的本地 `disco-elysium-ui` **1.0.3** 导出包，核对日期为 **2026-12-04**。来源目录：`C:/Users/shenshengyi/Documents/Codex/2026-12-03/wo-z/outputs/disco-elysium-ui`。该包的 README 指向 `Darkshenshen/disco-elysium-ui-skill`，README 与 SKILL.md 均声明版本 1.0.3；本说明描述所读取的本地版本，不宣称另行验证了远端仓库版本。

## 原创界面材质

`paper-light.svg`、`paper-dark.svg` 为原包原创纸纹；1.0.3 新增的 `dialogue-ink.svg`、`dialogue-frame.svg` 为原创半透明积墨与磨损边框，不是从游戏提取的透明 UI 皮肤。它们适用原包 [MIT 许可](SOURCE_LICENSE.md)，其中的版权声明与完整许可随产品保留。

| 原包路径 | 字节 | SHA256 |
|---|---:|---|
| assets/textures/paper-light.svg | 77252 | a955f1fd095d8d0ca4f68c3661a5d6c797a78c6b2c38f15f64d57fbb9b252e37 |
| assets/textures/paper-dark.svg | 77240 | bc3bff4e9f0b163dd185b4d4376995dc854d7313b3a4ab86f2a35cadccdc99e0 |
| assets/materials/dialogue-ink.svg | 1486 | ccd90526866909e6098c24b87f17f813c85d52bbdf8beeb5ddcf183236a5f77e |
| assets/materials/dialogue-frame.svg | 1513 | a08c8035d430cdec11ac063fe81f44f97df66491f60113257897f418768f233a |

纸纹的字节与此前1.0.2版本相同。材质作为离线 CSS 资源内联，未另行下载字体。

## 主协调者头像

Disco Cooperation 1.0.7 使用 [Harry Du Bois](https://discoelysium.wiki.gg/wiki/Harry_Du_Bois) 页面中 The Expression 对应的 [Portrait_you.png](https://discoelysium.wiki.gg/wiki/File:Portrait_you.png)。随包保存为 `characters/harry.png`，保留 368 × 512 原始 PNG 字节。[来源与校验](characters/harry.json) 单独记录，版权归游戏原权利人，不适用代码的 MIT 许可。

## 游戏原画与参考截图

本目录 `skills/*` 中的图像是 Disco Elysium 游戏美术，版权属于原权利人；不属于本包原创代码和文档的 MIT 许可范围。来源包不宣称已取得这些图像的通用商用或再分发授权。提供来源和作者信息不改变权利状态。

来源包另有 Creative Uncut 角色图集，但 Teammode 当前没有复制该角色图集。不得把原包的全部素材清单误写成当前产品已打包的内容。

技能：用户提供的 Imgur 相册，署名 Aleksander Rostov。24 张 PNG 原始尺寸 720×1000；[技能 manifest](skills/manifest.json) 保存原 URL、属性、名称、SHA256 和获取日期。原件不重绘、不放大、不改变版权归属。

按用户补充要求，本次另采用1.0.3来源包的四张官方 Steam 场景取景：`street`（暖灰街景）、`coast`（冷绿海岸）、`rooftops`（港口高处）与`interior`（废弃室内）。它们是内嵌原始 JPEG 的 SVG，属于游戏第三方图像，**不适用 MIT**；没有核实通用商用或再分发许可。选中项的官方页面、下载URL、原图尺寸与哈希、裁切坐标及权利声明保存在[背景来源清单](backgrounds/manifest.json)。不把这些游戏像素当作本项目原创素材。

| 项目源文件 | SVG字节 | SHA256 |
|---|---:|---|
| ui/backgrounds/street.svg | 518710 | 692b5dacde1dfc538d8dca1d4acdb51fbc56d0bf05707b6bf682687ef6b7cb3b |
| ui/backgrounds/coast.svg | 672695 | e1c688ac8f3658ee71e4aa7e5220a958fc647f8045bf6cedd89aac569c35490d |

| ui/backgrounds/rooftops.svg | 777522 | 8ef6e1177582dbe88f8586372fb4ec0818fd4974a95a3dd5530b74b69b74bc2e |
| ui/backgrounds/interior.svg | 326135 | bf8c91388a4e501ebfae6d2c20a33a83c5b76d9fc5e54e95d13cf2f9ea1582a2 |

SVG逐字节复制自来源包；仅来源包已有的viewBox取景，不修改、重绘、扩图或重新编码内嵌JPEG。背景清单的`file`相对于该清单指向项目源文件；`upstream_source_file`保留原包来源位置，并非运行时依赖。原始JPEG完整内嵌，不另存重复文件。发布构建把SVG离线内联到独立面板 HTML 与兼容包 HTML，无需访问来源站点。侧栏文案仍是业务记录，QA构造样例有明确标记，均不宣称为游戏原台词。

本项目与ZA/UM及游戏开发者没有隶属、合作或官方背书关系。

## 1.0.5 当前背景：用户提供的天际线壁纸

2026-12-08 用户提供 `disco-skyline-wallpaper-4k.png`，尺寸 3840×2160。当前面板统一内嵌 `ui/backgrounds/skyline.jpg`，以 JPEG quality 94 转换网页编码，保留原尺寸，不重绘或裁剪原图；CSS 根据窗口取景。原 PNG 和网页文件各自的 SHA256、字节数及转换说明见背景清单的 `wallpaper` 项。

该游戏美术归原权利人所有，不属于本项目 MIT 代码许可；用户提供文件不代表已核实额外的再分发许可。上文四张 SVG 留作历史来源记录，当前 CSS 不再内嵌这些场景。界面不提供场景选择器，也不读取此前保存的场景偏好。
