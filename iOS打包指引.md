# 足迹记录 App · iOS 打包指引（Capacitor 8）

本文档面向初学者，按步骤 GUI 操作即可。整个过程在你自己的 **Mac 电脑** 上完成（Linux 沙箱无法生成/编译 iOS 工程）。

---

## 〇、先理解整体流程

```
你在 Linux 沙箱写好的代码
   ↓  打包成 zip 传到 Mac
Mac 上 npm install → npm run build → 生成 dist/
   ↓
cap add ios → 生成 Xcode 工程
   ↓
Xcode 里配置权限/签名 → 真机运行或打包上架
```

> 关键点：定位权限和后台定位必须在 **Xcode 工程** 里配置，不能只在代码里写。

---

## 一、准备环境（Mac 上）

1. **安装 Xcode**（App Store 搜索 Xcode，安装后首次打开让它会安装 Command Line Tools）。
2. **安装 Node.js**：到 [nodejs.org](https://nodejs.org) 下载 LTS 版（22.x 或 24.x），双击安装。
3. 打开「终端」（访达 → 应用程序 → 实用工具 → 终端），后面所有命令都在终端里敲。

验证安装成功，终端输入：

```bash
node -v
npm -v
```

能显示版本号即可。

---

## 二、把项目传到 Mac

1. 在 Linux 沙箱里，把整个 `footprint-app` 文件夹压缩（排除 node_modules 和 dist 以减小体积）：
   ```bash
   cd /workspace
   zip -r footprint-app.zip footprint-app -x "footprint-app/node_modules/*" "footprint-app/dist/*" "footprint-app/backup/*"
   ```
2. 通过 AirDrop / 微信文件传输 / U 盘 等方式，把 `footprint-app.zip` 传到 Mac。
3. 在 Mac 上解压到一个好找的位置，比如 `文稿/footprint-app`。
4. 终端进入项目目录（把下面路径换成你实际解压的路径）：
   ```bash
   cd ~/Documents/footprint-app
   ```

---

## 三、安装依赖并构建 Web 资源

在终端依次执行（每行敲完按回车，等它跑完再敲下一行）：

```bash
npm install
npm run build
```

- `npm install`：下载依赖（可能需要几分钟，耐心等）。
- `npm run build`：把代码打包到 `dist/` 目录。

看到 `✓ built in ...` 字样说明构建成功。

> 以后每次改了代码，都要重新执行一次 `npm run build`，然后再执行 `npx cap sync`（见第六节）。

---

## 四、生成 iOS 工程

终端执行：

```bash
npx cap add ios
```

成功后会多出一个 `ios/` 文件夹。这步只需要做一次。

然后用 Xcode 打开工程：

```bash
npx cap open ios
```

（也可以手动双击 `ios/App/App.xcworkspace` 打开。）

---

## 五、在 Xcode 里配置定位权限（关键步骤）

在 Xcode 左侧文件导航栏中，点选最上面的 **App** 项目图标（蓝色），中间区域选择 **TARGETS → App**，然后切到 **Info** 标签页。

### 5.1 添加定位权限说明

在 **Custom iOS Target Properties** 列表里，把鼠标移到任意一行，右键 → **Add Row**，依次添加下面两项（Value 随便写中文说明）：

| Key | Value（弹窗文案） |
|-----|------------------|
| `NSLocationWhenInUseUsageDescription` | 需要定位权限来记录你的出行轨迹 |
| `NSLocationAlwaysAndWhenInUseUsageDescription` | 需要在后台持续记录轨迹，以便完整保存行程 |

> 说明：这两项不填的话，App 一启动请求定位就会**直接闪退**。

### 5.2 开启后台定位

仍然在 **Info** 标签页，找到 **Custom iOS Target Properties**，添加：

| Key | Value |
|-----|-------|
| `UIBackgroundModes` | 点左边的箭头展开，点 `+`，选择 **Location**（位置更新） |

> 这一步是实现「后台自动记录」的核心。不开的话，锁屏或切到后台后定位会停止。

### 5.3 设置 Bundle Identifier（可选）

在 **General** 标签页 → **Identity** → **Bundle Identifier**，默认是 `com.tt.footprint`。如果要上架，改成你自己的（格式如 `com.你的名字.footprint`），且必须和你在 Apple 开发者后台注册的唯一 ID 一致。

---

## 六、同步 Web 资源到 iOS 工程

每次改完代码并 `npm run build` 后，都要执行：

```bash
npx cap sync ios
```

它会把 `dist/` 里的新代码复制进 iOS 工程。

---

## 七、真机运行（需要 Apple ID，免费即可）

1. 用数据线把 iPhone 连到 Mac，iPhone 上弹出「信任此电脑」时点「信任」。
2. Xcode 顶部工具栏的设备选择器，从「Any iOS Simulator」改成你连接的 **iPhone 名称**。
3. 在 **TARGETS → App → Signing & Capabilities** 标签页：
   - 勾选 **Automatically manage signing**（自动管理签名）。
   - **Team** 下拉框选 **Personal Team**（用你的 Apple ID 登录即可，Xcode → Preferences → Accounts 添加 Apple ID）。
   - 如果 Bundle Identifier 被占用报错，改成一个 globally 唯一的名字（比如加你的名字拼音）。
4. 点 Xcode 左上角的 **▶（Run）** 按钮（或 `Cmd + R`），App 会安装到你的 iPhone 上。

> 免费 Apple ID 签名的 App 有 7 天有效期，过期需重新运行。个人自用完全够。

### 首次运行注意

- 打开 App 后点「开始记录」，系统会弹定位权限弹窗，请选择 **「始终允许 / 始终」**（一定要选「始终」，否则后台定位不生效）。
- 如果弹窗只给了「使用期间」，到 iPhone **设置 → 隐私与安全性 → 定位服务 → 足迹记录 → 改成「始终」**。
- 同时确认 **设置 → 隐私与安全性 → 定位服务** 总开关是开着的。

---

## 八、常见问题排查

| 现象 | 原因 | 解决 |
|------|------|------|
| 一点「开始记录」就闪退 | 没填定位权限说明 | 回到 5.1 添加两个 Key |
| 锁屏后不再记录 | 没开后台定位模式 | 回到 5.2 添加 UIBackgroundModes = Location |
| 定位权限弹窗没有「始终」选项 | Bundle 用免费签名时的限制或系统版本 | 先选「使用期间」，再到系统设置里改成「始终」 |
| 修改代码后真机还是旧界面 | 没重新构建同步 | 依次执行 `npm run build` 和 `npx cap sync ios`，再重新 Run |
| Xcode 报 Signing 错误 | Bundle ID 被占用或没选 Team | 换一个唯一 Bundle ID，选 Personal Team |

---

## 九、当前第一版功能清单

- ✅ 一键开始 / 暂停 / 继续 / 结束记录
- ✅ 实时显示里程、时长、速度、轨迹点数
- ✅ 按速度自动判断出行方式（步行 / 骑行 / 驾车 / 静止），表格统计里程与占比
- ✅ 历史轨迹列表（本地保存，按时间倒序）
- ✅ 纯本地存储，不上传任何数据
- ✅ 浏览器演示模式（不依赖 GPS，方便先看界面效果）

### 后续可扩展（第二版再做）

- 地图可视化（点亮城市、绘制轨迹线路）——可接入高德/百度地图 SDK 或 Leaflet
- 足迹相册、壁纸生成
- GPX 导出、iCloud 备份
- 自建会员订阅体系（需接 StoreKit / 内购）

---

## 十、配色说明（按你的偏好）

- **红色** = 进行中 / 里程增长（涨）
- **绿色** = 已完成 / 保存成功（对应「结束保存」按钮）
- 深色背景，紧凑布局，表格化展示，数据用等宽字体对齐
