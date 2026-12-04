# 越狱 iPhone 安装 · 出 IPA 指引

## 为什么不能在聊天里直接给你 IPA？

iOS 应用必须用 **macOS + Xcode** 编译（Apple 的编译工具链只能在 Mac 上跑），当前沙箱是 Linux，无法生成 IPA。但你有越狱手机，可以用下面的「云端 Mac 免费编译」方案——**不用买 Mac、不用付费**，几分钟出 IPA。

> 说明：这是你自己写的原创 App，打包安装到自己的设备完全合规。

---

## 方案 A：GitHub 云端编译（推荐，全程网页操作）

GitHub 免费提供 macOS 云主机，我已经把编译配置写好了（`.github/workflows/build-ipa.yml`），你只需传代码 + 点按钮。

### 第 1 步：注册 GitHub 账号（已有就跳过）

打开 https://github.com，用邮箱注册。免费。

### 第 2 步：新建仓库并上传代码

1. 点右上角 **+** → **New repository**。
2. Repository name 随便填，比如 `footprint-app`。
3. 选 **Private**（私有，别人看不到你的代码）。
4. 点 **Create repository**。
5. 在仓库页面点 **uploading an existing file**（上传已有文件）。
6. 把项目文件夹里**所有这些文件和文件夹**拖进去上传：
   - `src/` 文件夹
   - `.github/` 文件夹（藏起来的文件夹，显示隐藏文件才能看到；**这个必须有**，是编译配置）
   - `index.html`、`package.json`、`package-lock.json`
   - `vite.config.js`、`capacitor.config.json`
   - 两个 md 文档（可选）
   - **不要上传** `node_modules/`、`dist/`、`backup/`、`footprint-app.zip`
7. 点 **Commit changes** 提交。

> 小技巧：也可以直接把 `footprint-app.zip` 上传到 https://github.com/new 时解压后整体拖入，但记得 `.github` 这个隐藏文件夹要一起带上。

### 第 3 步：触发编译

1. 在仓库页面点顶部 **Actions** 标签。
2. 左侧列表会出现 **「Build IPA (越狱设备 / AppSync)」**，点它。
3. 右侧点 **Run workflow** → 绿色按钮 **Run workflow**。
4. 等 3-8 分钟（首次会慢一些），刷新页面，任务完成后点进去。
5. 页面下方 **Artifacts** 区域有个 `footprint-unsigned-ipa`，点它下载（是个 zip，解压后得到 `.ipa` 文件）。

> 如果 Actions 页面提示「Enable workflows」，点绿色按钮启用即可。

### 第 4 步：装到越狱 iPhone

编译出的是**未签名 IPA**（越狱设备专用），安装方法任选其一：

**方法 1：Filza + AppSync Unified（最常见）**
1. 在 Cydia / Sileo / Zebra 里安装 **AppSync Unified**（源：https://cydia.akemi.ai/ ），装完重启手机。
2. 把 IPA 文件传到手机（用 Filza 的文件管理、AirDrop、或爱思助手「文件管理」）。
3. 在 Filza 里找到 IPA → 点它 → **Installer / 安装**。
4. 桌面出现「足迹记录」图标，打开即可。

**方法 2：爱思助手（电脑端最简单）**
1. 电脑装爱思助手，手机数据线连上，信任设备。
2. 「应用游戏」→「安装 IPA」→ 选择下载好的 IPA。
3. 越狱设备同理需要先装 AppSync Unified。

### 第 5 步：首次打开设置定位

- 打开 App 点「开始记录」，弹窗选 **「始终允许 / 始终」**（后台记录必须）。
- 若只给了「使用期间」，到 设置 → 隐私与安全性 → 定位服务 → 足迹记录 → 改为「始终」。

---

## 方案 B：在 Mac 上自己编译（不想用 GitHub 的话）

如果你有朋友的 Mac 或自己后续买了 Mac，用前面那份 `iOS打包指引.md`：

```
npm install → npm run build → npx cap add ios → npx cap open ios
```

在 Xcode 里配好定位权限后，选「Any iOS Device」→ Product → Archive → Distribute App → Ad Hoc / Development，导出 IPA。越狱设备同样需要 AppSync Unified 安装。

---

## 方案 C：租云端 Mac（不想注册 GitHub 的备选）

- **MacinCloud**、**MacStadium** 等按小时租 Mac，远程桌面操作，按方案 B 步骤打包。
- 或者用 **Codemagic / Bitrise** 这类 CI（也提供免费额度），本质是方案 A 的图形化版本。

---

## 常见问题

| 现象 | 原因 | 解决 |
|------|------|------|
| Actions 任务失败，报 xcodebuild 错误 | 项目依赖版本变化 | 把错误日志发给我，我帮你改配置 |
| 装完 IPA 打开就闪退 | 没装 AppSync Unified | Cydia/Sileo 装 AppSync Unified 并重启 |
| 定位弹窗没有「始终」选项 | iOS 版本或签名方式限制 | 先选「使用期间」，再到系统设置改「始终」 |
| 锁屏后不记录 | Info.plist 后台模式没写进去 | 检查 workflow 的第 5 步是否执行成功 |
| 下载 Artifact 提示要登录 | GitHub 未登录 | 登录 GitHub 账号后再下载 |

---

## 关于签名的说明

- 这份 IPA 是**未签名**的，专供越狱设备（配合 AppSync Unified）使用。
- 如果你想装到**未越狱**的 iPhone，需要用 Apple 开发者账号（每年 688 元）做正式签名，或用免费 Apple ID 自签名（7 天有效）——那走方案 B 在 Xcode 里操作即可。
