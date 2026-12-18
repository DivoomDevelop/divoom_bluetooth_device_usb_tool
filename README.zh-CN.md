# Divoom USB 表盘工具与本地 MCP

[English](README.md) · **简体中文**

用电脑设计 Tivoo Mini 表盘，通过 USB 保存到设备，随时读回修改。桌面编辑器负责排版，本地 MCP 服务可以自动更新内容。例如，让夜景列车继续行驶，只把“专注中”改成“休息一下”。支持分层的设备可以复用整段动画。编辑器与 MCP 共用本地队列，无需账号或云端服务。

[下载 Windows x64 安装程序和两种 Mac DMG](https://github.com/DivoomDevelop/divoom_bluetooth_device_usb_tool/releases) · [USB 二次开发](#usb-json-v1-二次开发手册) · [MCP 工具清单](#mcp-工具清单)

安装版启动时检查本仓库 GitHub Releases，包括标明为测试版的发布。遇到 GitHub 匿名请求限流时，改读本仓库的 `updates.json`。底栏也可手动检查。Windows 用户确认后下载，按 GitHub 发布的大小和 SHA-256 校验，安装前再次校验。保存当前工程、退出正在使用的 MCP 客户端后确认安装。Mac 提示可用版本并打开对应发布页。检查失败不影响离线编辑。检查和下载不会发送工程、素材或 USB 设备信息。源码开发模式不自动检查。

## 使用

1. 启动 Windows 安装版，或运行本地构建后的 `dist/win-unpacked/Divoom USB Watchface.exe`。Mac 按芯片选择 arm64（Apple Silicon）或 x64（Intel），打开 DMG 将应用拖入“应用程序”。Windows 测试版未签名，Mac 使用临时签名，未经 Apple 公证。请从本仓库下载并校验文件。
2. 从“内置模板”选取设计，或切换“我的设计”新建。在左栏导入底图，右栏添加组件。画布可拖动、右下角缩放、方向键微调。使用“保存工程”写入本机数据库。导出 JSON 包含本地原始底图，请在本机保管。
3. 设备需运行带 USB 表盘协议的固件。连接后程序会识别设备，也可用“刷新 USB”。按硬件、实际画布和兼容能力启用操作。选定设备后首次下发由设备分配编号，以后同一工程对同一设备更新原编号。编辑器和 MCP 每次下发成功后都会自动显示该表盘，原开机表盘保持不变。
4. “设备表盘”支持读回、切换、删除和设置开机表盘。删除开机表盘前先选择替代项。版本冲突时以设备为准，未提交内容作为独立草稿保留在本机。设备端只保存处理后的素材和编辑数据。
5. 点击“复制 MCP 配置”将当前安装位置对应的 JSON 粘贴至本地 MCP 客户端，之后可关闭编辑器。移动应用后需重新复制。选择支持本地处理的客户端和模型，避免客户端自行将工具返回或输入传至外部。工具不提供云发现、发布、云重置或任意命令透传。

## MCP 快速更新

在带有 `McpLayers` 的固件上，调用 `watchface_get_local` 读取 60000，修改返回的 `itemList` 中的文字或组件颜色，再用 `watchface_patch_local` 传入完整的 `itemList`。省略 `imagePath` 和顶层 `color` 可保留原动画。顶层 `color` 用于设置纯色底图。第一次修改旧动画时设备从工程中提取未叠字的 JPEG 序列，以后直接复用。返回的 `backgroundBytes` 表示写入的底图字节数。

## 视频投屏

- 在“视频投屏”选择编码后打开本机视频。仅发送画面，可在底栏停止投屏。
- Windows x64 搭配兼容固件默认使用 Bulk JPG 硬解。另可选 Zstd RGB565、Zstd RGB888 和 DIVOOM 调色板。Bulk 使用设备已有的大容量存储接口传输自定义 JSON 帧，不读写磁盘扇区。系统拒绝访问时可改用 HID。macOS 当前仅支持 HID。
- MCP 的 `codec` 默认是 `hid`，可选 `jpg`、`zstd565`、`zstd`、`divoom`。Bulk 要求 `scale: 1`，按设备声明的 LCD 原始分辨率发送。DIVOOM 调色板为实验功能，实际效果与 USB 负载和画面复杂度有关。JPG 和调色板有损，保留 RGB565 像素请选择 `zstd565`。
- MCP 调用 `watchface_video_frame`，传 `filePath` 指定本机 PNG、JPEG 或裸 RGB565 文件，或用 `rgb565` 传单帧 Base64。像素按行排列，高字节在前。每次等待上一帧回复后再发下一帧。
- HID 的 `scale` 为 1、2、4 时，Tivoo Mini 分别接收 160 × 128、80 × 64、40 × 32 的帧。原尺寸最清晰，流畅优先使用 40 × 32。新固件可用压缩和差分帧，帧率取决于画面变化幅度。编辑器仅对变化很小的颜色做近似，MCP 裸帧精确保留 RGB565。连续发送裸帧时传入 deviceId 可复用连接。MCP 单帧保持时间 `holdMs` 默认 5000，可设 100 至 30000 毫秒。
- 使用 `watchface_stop_video` 或等待超时恢复下方画面。投屏不保存视频文件到设备，也不修改当前表盘版本和开机设置。

## 连接诊断与重连

在“设备表盘”查看当前显示和开机表盘编号。设备离线时，编辑器仍可在本机保存工程。重新接入后，工具优先匹配本次会话已选的 DeviceId。换成另一台设备时，请手动选择。重连不会自动下发草稿。

MCP 可通过 `watchface_usb_status` 获取设备和诊断列表。系统没有可用的相关 HID 接口时会报告 `OFFLINE`，无法仅凭此状态确定供电或线材问题。检测到控制接口但缺少表盘接口时报告 `NO_FACE_HID`。表盘握手失败时报告 `HANDSHAKE_FAILED`。工具和 MCP 都不执行固件烧录或设备复位。

`watchface_get_clock_state` 读取 `CurrentClockId`、`PowerOnClockId` 和分页合并后的 `Items`。写入中断时先核对表盘列表与版本，必要时读回后再操作。旧的 `watchface_list_devices` 和 `watchface_clock_catalog` 仍返回数组。

## 显示与文件格式

- 硬件 `343` 采用 160 × 128 画布。动态时钟和日期由设备使用字体 ID 实时绘制，电脑以系统字体预览，字形和行高可能有差异。编辑器将静态文字及图片合入底图，设备工程保留其可编辑参数。MCP 在支持分层的设备上单独保存静态层。时间组件始终显示在静态素材之上。
- JPG、PNG 和 GIF 从电脑读取，设备使用类型 31 的 JPEG 帧文件。GIF 采用平均帧延时。当前编码器上限为 255 帧，每个处理后文件最多 12 MiB，每帧最多 100 KiB。在硬件 `343` 上已验证 [32 帧夜景列车测试素材](test/metro.cjs)，帧间隔 100 ms。可用容量取决于设备。
- 协议约定见 [下方二次开发手册](#usb-json-v1-二次开发手册)。首版通过厂商自定义 HID 接口连接，筛选 VID 4C4A、Usage Page FF02、Usage 02。仅有音频、U 盘和用户控制 HID 时不能传表盘。
- 本地代理按设备串行处理完整命令，空闲后自动退出。连接中断时先读回设备表盘，确认状态后再继续操作。测试包无网络上传入口。

## USB JSON v1 二次开发手册

以下协议覆盖编辑器与 MCP 使用的应用层命令。表盘、媒体控制和声卡可以共用一根 USB 数据线。设备升级由原厂工具独立完成。本文不涉及固件烧录、磁盘扇区读写或蓝牙协议。

| 通道 | Tivoo Mini 接口 | 用途 |
| --- | --- | --- |
| 自定义 HID | VID 0x4C4A，PID 0x5455，MI_04，Usage Page 0xFF02，Usage 0x02 | 握手、表盘、视频、设备控制和状态。中断 OUT 0x04、IN 0x84 |
| MSC Bulk | MI_00，OUT 0x01、IN 0x81 | Windows 高速视频专用 BOT 命令。须与 HID 属于同一设备 |
| UAC | MI_01 音频功能 | 系统管理的音频流。投屏不占用声卡接口 |
| 消费者控制 HID | MI_05 | 系统媒体键。请勿向该接口发送表盘命令 |

### 1. 第一次通信

按 VID、Usage Page 和 Usage 枚举，打开目标 HID 路径。每次重连重新握手，按返回的 `DeviceId` 确认目标。不要按设备出现顺序自动重发写操作。自写 USB 客户端时先关闭可能占用同一接口的程序。若要和编辑器共用设备，使用下文的本地代理。

- 发送 UTF-8 JSON 对象，末尾追加 LF（0x0A），再按 64 字节切分，末包补零。Node HID 写入时在每个报告前加一个 0 作为报告 ID，共 65 字节。读取 64 字节有效载荷，若收到 65 字节且首字节为 0，先剥离报告 ID。逐包去末尾填充，拼到 LF 后再解码 UTF-8。
- 一个设备上一次只等一个响应。通用请求含 `Protocol: 1`、非空字符串 `RequestId`（建议递增数字字符串，最多 48 字节）及 `Command`。除握手外，加入整数 `DeviceId` 和 `Client`（`Editor` 或 `MCP`）。字段名区分大小写。普通请求建议限制为 2048 字节以内，视频按协商上限发送。
- 正常响应回显协议、命令、请求 ID 和设备 ID。`ReturnCode=0` 成功，409 为版本冲突，其他错误读取 `Error`。校验响应归属后再发下一条。工具读取响应的超时为 5 秒。快速视频 ACK 是唯一的紧凑响应。
- 所有示例中的设备 ID 和版本仅作说明，实际值从设备读出。单行发送时去掉示例间的空行。

```json
{"Protocol":1,"RequestId":"1","Command":"Device/GetHardwareVersion"}
```

```json
{"Protocol":1,"RequestId":"1","Command":"Device/GetHardwareVersion","ReturnCode":0,"DeviceId":123456,"Model":"Tivoo Mini","Hardware":343,"Software":343013,"CanvasWidth":160,"CanvasHeight":128,"ScreenCount":1,"MaxJsonBytes":8704,"MaxChunkBytes":768,"VideoChunkBytes":6144,"ClockSchema":1,"ComponentSet":"TivooMiniV1","McpClockId":60000,"ToolClockMin":60001,"ToolClockMax":69999,"AssetFormats":[31],"Capabilities":["LocalClock","Animation","FontList","ClockSelect","PowerOnClock","Brightness","ScreenPower","McpLayers","Video565","VideoRuns","VideoAck","BulkJpeg1","BulkDivoom32","BulkZstd"]}
```

`CanvasWidth/CanvasHeight` 定义表盘画布。工具为视频优先读取成对的 `LcdWidth/LcdHeight`，其次是 `ScreenWidth/ScreenHeight`，两者均未提供时沿用画布。前两组是供兼容产品使用的可选扩展。当前 Tivoo Mini 返回画布尺寸。视频限定单屏，使用正整数宽高，单边最多 4096。画面等比缩放、居中补黑。未知硬件按能力协商，只有兼容组件集、格式和表盘协议的设备才可写表盘。

### 2. 查询与控制

下表列出通用字段以外的参数。列表从 `Cursor: 0` 开始，用返回的 `NextCursor` 继续，缺失或为 0 时结束。游标必须递增。

| Command | 添加的请求字段 | 成功响应或行为 |
| --- | --- | --- |
| `Device/GetHardwareVersion` | 无 | 上述硬件、屏幕、协议和能力 |
| `Device/GetLocalClockList` | Cursor | Items 中含 ClockId，本地表盘另有 Version。返回 CurrentClockId 和 PowerOnClockId |
| `Device/GetLocalFontList` | Cursor | Items 是字体编号数组 |
| `Device/GetLocalDisplayStatus` | 无 | 调试固件提供当前和开机表盘、UpMs、BootFlags、ResetSource、Frames、BlackFrames、WhiteFrames、WaitOverlays 和视频计数 |
| `Channel/SetClockSelectId` | ClockId | 切换到已有表盘，返回 ClockId，不改开机设置 |
| `Channel/SetPowerOnClockId` | ClockId | 仅 Editor 可用，不能选 60000。返回 PowerOnClockId 和 ClockId |
| `Sys/GetBrightness` | 无 | Brightness |
| `Channel/SetBrightness` | Brightness，整数 0～100 | Brightness |
| `Channel/GetOnOffScreen` | 无 | OnOff |
| `Channel/OnOffScreen` | OnOff，0 关屏，1 开屏 | OnOff |

```json
{"Protocol":1,"RequestId":"2","Command":"Device/GetLocalClockList","Client":"Editor","DeviceId":123456,"Cursor":0}
```

```json
{"Protocol":1,"RequestId":"3","Command":"Channel/SetBrightness","Client":"MCP","DeviceId":123456,"Brightness":65}
```

### 3. 双向同步与写入事务

`60000` 由 MCP 维护。编辑器在 `60001`～`69999` 内按设备分配编号。预置 ID 可查询和切换。用 `(DeviceId, ClockId, Version)` 标识版本。多设备同步时分别保存版本。

| Command | 请求字段 | 返回与约束 |
| --- | --- | --- |
| `Device/GetLocalClockInfo` | ClockId，MCP 可加 LayoutOnly=1 | Version、projectSize、projectCrc、bgSize、bgCrc。MCP 还有 Layered、FrameCount。若返回 Compact=true，读取 project 时附加 Compact=1 |
| `Device/ReadClockChunk` | ClockId、Version、AssetId、Offset、Length | AssetId 为 project 或 bg。Data 为 Base64，NextOffset 为下一字节偏移。读完后按声明大小和 CRC32 校验 |
| `Device/BeginClockWrite` | Mode、ClockId、OperationId、BaseVersion、TotalBytes 和各资源的大小与校验值 | 返回实际 ClockId 和 TransferId。设备一次只保留一个写事务 |
| `Device/WriteClockChunk` | 事务字段、AssetId、Offset、Length、Data | 每项资源从偏移 0 开始，依次写完再换下一项。要求 NextOffset=Offset+Length |
| `Device/CreateLocalClock` | 事务字段 | 提交 Create，返回 ClockId 和 Version，自动显示 |
| `Device/PatchLocalClockInfo` | 事务字段 | 提交 Update，原编号更新并自动显示 |
| `Device/AbortClockWrite` | 事务字段 | 取消尚未提交的写入 |
| `Device/GetOperationStatus` | ClockId、OperationId | Committed 表示当前版本是否对应本次操作，另有 Version。提交超时先查询 |
| `Device/DeleteLocalClock` | ClockId、BaseVersion | 仅编辑器自建表盘可删。删除开机表盘前必须先更换开机表盘 |

事务字段为 `ClockId`、`TransferId`、`OperationId`。每次新操作生成 32 位无连字符的 UUID 字符串作为 OperationId。Create 时编辑器传 ClockId=0，MCP 传 60000，BaseVersion 为空串。Update 传已有编号和当前版本。开始后采用返回的编号及 TransferId。计数单位均为 Base64 编码前的字节。CRC 为无符号 IEEE CRC32，Node 24 可直接用 `zlib.crc32(buffer)`。分块上限是 MaxChunkBytes，当前为 768。遇到 VERSION_CONFLICT 重新读取，以设备版本为准，保留本地草稿。

资源按以下顺序写入。Begin 使用原字段名加 Size 和 Crc，例如 `projectSize`、`projectCrc`。TotalBytes 是本次实际发送资源大小之和。

1. **project** 为 UTF-8 工程 JSON，包含 w、h、name、description、frames、color、delay、items。名称 1～40 字节，最多 32 个组件。frames 是处理后的 JPEG Data URL 数组。每个工程和背景资源分别不超过 12 MiB。
2. **bg** 为格式 31。六字节头依次为十进制 31、帧数（1～255）、延时毫秒高字节、延时低字节、高度除以 16、宽度除以 16。宽高均为 16 的倍数。延时 1～65535 ms。每帧依次写 4 字节大端长度和 JPEG 数据，每帧最多 100 KiB。
3. **config** 为 UTF-8 JSON，最多 8192 字节，例如 `{"Name":"Time","ItemList":["0,32,160,48,4,3,1,2,FFFFFF,000000,0,"]}`。逗号字段依次为 x、y、宽、高、类型、设备对齐、分隔符、字体、前景色、背景色、保留值和末尾空字段。编辑器 align 1/2/3 分别表示左/右/中，设备值为 4/5/3。类型 1～9 依次为秒、分、时、时分、时分秒、英文星期、年、日、月，12 为星期，15 为 AM/PM，153 为年月日。字体以查询结果为准。
4. **ink** 仅用于具有 McpLayers 能力的 MCP 事务。Begin 增加 Layers、FrameCount、Delay、inkSize、inkCrc。每个非透明像素 5 字节，依次为行优先像素索引（大端 16 位）、RGB565（大端 16 位）、Alpha。无文字层时大小和 CRC 均为 0，不发送空分片。Layers=New 时写入底图，纯色对应 FrameCount=0 和一张背景帧。Layers=Reuse 保留原 FrameCount，省略 bg、bgSize 和 bgCrc，只写工程、配置和变化的叠加层。详见 [媒体编码](shared/media.cjs) 和 [写入实现](shared/protocol.cjs)。

### 4. HID 实时视频

| Command | 字段 | 响应 |
| --- | --- | --- |
| `Device/PutVideoFrame` | 每片含 FrameId、Offset、Length、Data。首片另加 Scale、HoldMs、Crc，可选 RunBytes 和 Prev | NextOffset，末片 Accepted=true |
| `Device/StopVideo` | 无 | 停止 HID 或 Bulk 投屏，恢复原显示，不更改表盘版本 |
| `Device/StartBulkVideo` | Token、HoldMs | 回显 Token、MaxBytes，详见下一节 |

- FrameId 每帧换一个 32 字符标识。Scale 为 1、2、4，宽高必须整除。HoldMs 为 100～30000。RGB565 按行从左到右、从上到下，大端顺序。红绿蓝三像素的十六进制为 `F800 07E0 001F`。帧长是 LCD 宽 × 高 × 2 ÷ Scale²。
- Crc 对**还原后的整帧**计算。偏移和长度使用当前传输负载的字节数。普通帧按 MaxChunkBytes 切片。声明 VideoRuns 且提供 VideoChunkBytes 时，视频分片最多 6144 字节，仍须满足 MaxJsonBytes。数据逐片独立 Base64 编码。
- 固件声明 VideoRuns 后可发压缩帧。RunBytes 为压缩字节数。每段控制字节高两位为操作，低六位加一是像素数。低六位为 63 时改读紧随的两字节大端实际像素数。操作 0 后接原始像素，1 后接一个重复色，2 保留上一帧相同位置，3 复制本帧上一行。操作 2 需 Prev 指向同尺寸上一帧的 FrameId。出现 NEED_KEY 时重新发送独立帧。实现见 [video.cjs](shared/video.cjs)。
- 声明 VideoAck 后每片可传 Quick=1，RequestId 长度不超过 10 时成功响应形如 `{"V":1,"I":"4","D":123456,"N":768,"A":0}`。依次是确认版本、请求 ID、设备 ID、下一偏移和整帧是否完成。失败仍返回通用错误。

### 5. Windows Bulk 视频

只在设备声明对应编码能力、HID 与存储接口序列号一致时使用。[Windows 助手](scripts/bulk-win.cpp) 仅匹配 Tivoo Mini 的 BR28 UDISK、MI_00、LUN 0。其他 USB 标识的产品需适配传输层，可先使用 HID。OS 访问权限不足时可改用 HID。不要发送标准磁盘写入命令。

1. 先通过 HID 发送 `Device/StartBulkVideo`。Token 为随机正整数，最大 2147483647。核对回显 Token 和 MaxBytes。每次重连建立新会话，Seq 从 1 递增。
2. 使用 USB Mass Storage BOT 厂商命令，方向 OUT。16 字节 CDB 中第 0 字节为 0xC9，偏移 2～5 写入四字节大端 Token，偏移 10～15 写入 ASCII `DVJPG1`，其余填零。Windows 通过 `IOCTL_SCSI_PASS_THROUGH_DIRECT` 请求，驱动负责 BOT 封装和状态。
3. 负载是一个 UTF-8 JSON 对象，字段为 DeviceId、Token、Seq、Fmt、Crc、Data。Data 是单帧编码结果的 Base64，Crc 为编码结果的 CRC32。对象后补空格，最后一个字节是 LF。总长度向上对齐到 512，不能超过协商上限，当前最大 63488 字节。原始编码结果最多 47100 字节。512 字节对齐是应用层约定，USB 端点包长未改变。
4. 设备收到后异步解码。通过 HID 查询 `Device/GetLocalDisplayStatus`。BulkRx 为入队数，BulkDrop 为丢弃数，JpegBad 为处理失败数，JpegHw、Zstd、Divoom 为各类解码计数。用本次 LcdVideo 增量减一乘 1000，再除以 LcdLastMs 与 LcdFirstMs 之差估算送屏 FPS。至少需要两帧及非零间隔。LcdMaxGap 单位为毫秒。传输成功并不保证已送屏。
5. 结束时调用 `Device/StopVideo`。传输超时先停止，再识别设备，确认设备 ID 和视频能力后重新开始。工具不会自动重发失去确认的写入。

| Fmt | 能力 / MCP codec | 编码结果 |
| --- | --- | --- |
| 1 | BulkJpeg1 / jpg | 基线 JPEG，设备硬解，当前默认上限 12000 字节。电脑按编码大小调节质量 |
| 2 | BulkDivoom32 / divoom | 实验功能。按从左到右、从上到下拼接 32 × 32 调色板 I 帧，LCD 宽高均需能被 32 整除 |
| 3 | BulkZstd / zstd | 逐像素 R、G、B，Zstd 压缩。超过 47100 字节时尝试 Fmt 4 |
| 4 | BulkZstd / zstd565 | 大端 RGB565 的 Zstd 帧。解压后字节数为宽 × 高 × 2 |

DIVOOM 块头为 `AA | 块总长 u16LE | 延时 40 u16LE | 03 | 色数 N | 00`。工具使用 2、4、8、16 色。调色板每色占 3 字节，前两个字节为大端 RGB565，第三字节填零。随后 1024 个像素索引使用每个 log₂(N) 位、低位优先连续打包。参考 [bulk-encode.cjs](shared/bulk-encode.cjs)。

### 6. 错误处理及可运行示例

| Error | 建议 |
| --- | --- |
| BAD_JSON、BAD_PROTOCOL、BAD_COMMAND | 检查换行、RequestId、命令拼写和版本 |
| DEVICE_NOT_READY、DEVICE_MISMATCH、INDEX_UNAVAILABLE | 停止写入，重新握手并确认设备 ID |
| READ_ONLY、NOT_FOUND、CHANGE_BOOT_FIRST | 检查角色、编号及开机表盘 |
| VERSION_CONFLICT、STALE_TRANSFER | 先查目录及版本，再重新开始事务 |
| BAD_RANGE、BAD_OFFSET、BAD_DATA、CRC_FAILED | 核对分片顺序、Base64 和字节级 CRC。写入未提交时取消事务 |
| BAD_SIZE、BAD_FORMAT、BAD_LAYERS、BAD_FRAME_COUNT、NO_BACKGROUND | 核对素材头、组件、帧数和底图复用条件 |
| NO_SPACE、ID_EXHAUSTED、NO_MEMORY、BUSY | 检查设备容量、编号或当前会话。不要自动删除用户表盘 |
| FILE_MISSING、READ_ERROR、WRITE_FAILED、COMMIT_FAILED | 停止操作，先读回确认。提交超时使用 GetOperationStatus |
| BAD_FRAME、STALE_FRAME、BAD_RUN、NEED_KEY、DISPLAY_NOT_READY | 丢弃未完成帧，重新发送独立帧或停止视频 |

在仓库根目录保存为 `probe-example.cjs`，执行 `node probe-example.cjs`。该示例只读取设备状态。更多封装见 [client.cjs](shared/client.cjs)、[service.cjs](shared/service.cjs) 和 [hid.cjs](shared/hid.cjs)。

```js
const {request} = require('./shared/client.cjs')
async function main() {
  const {devices, issues} = await request('Editor', 'status')
  if (devices.length !== 1) return console.log(devices, issues)
  const {DeviceId, Hardware, videoWidth, videoHeight} = devices[0]
  console.log({DeviceId, Hardware, videoWidth, videoHeight})
  const state = await request('Editor', 'catalog', {DeviceId})
  console.log(state.CurrentClockId, state.PowerOnClockId, state.Items)
}
main().catch(console.error)
```

## MCP 工具清单

使用 stdio，所有工具均可传入整数 `deviceId`。多台设备连接时请明确指定。以下名称均加 `watchface_` 前缀。调用成功时读取 `content[0].text` 的 JSON，失败检查 `isError`。完整输入结构可通过 MCP `tools/list` 或 [server.cjs](mcp/server.cjs) 查看。

| 工具名（省略前缀） | 参数与用途 |
| --- | --- |
| list_devices、usb_status、get_device_info | 设备列表、连接诊断、硬件和画布信息 |
| get_clock_state、clock_catalog、get_store_market_list | 当前和开机表盘、设备表盘列表、可切换的本地表盘 |
| get_fonts_local、font_catalog、disp_catalog | 设备字体、字体列表和组件字典 |
| template_search、layout_suggest | query 可筛选模板。传 deviceId 按实际画布建议布局 |
| get_local | 读取 60000 的 Version、frameCount、itemList 等，省略图像字节 |
| create_local_clock、patch_local | 创建或替换、局部更新 60000。可传 name、color、imagePath、itemList。itemList 是完整替换列表 |
| set_clock_select | clockId 为已存在的编号 |
| get_brightness、set_brightness | 查询亮度或传入 brightness（0～100） |
| get_screen_status、onoff_screen | 查询屏幕或传入 onOff（0 或 1） |
| video_frame、stop_video | 单帧参数见上文。停止后恢复下层显示 |
| protocol_quick_reference | 查询离线使用约定 |

只读资源包括 `divoom://usb/guide`、`divoom://usb/components`、`divoom://usb/templates`。示例会替换 MCP 表盘的组件列表并保留已有背景。需要先创建 60000，并确认设备支持示例字体和尺寸。

```json
{"name":"watchface_patch_local","arguments":{"deviceId":123456,"itemList":[{"type":"text","x":4,"y":4,"w":152,"h":24,"text":"Focus","color":"#FFCC55","align":3,"font":2},{"type":4,"x":0,"y":38,"w":160,"h":54,"font":2,"color":"#FFFFFF","align":3}]}}
```

## 测试范围

0.1.6 在 Windows x64 上播放 12 秒、30 FPS 的本地列车片段，同时向 Tivoo Mini UAC 连续播放静音数据。全尺寸 160 × 128 下，一次完整四编码对比的 LCD 送屏结果如下。编码、源素材及主机调度都会影响结果，平均值不保证每帧间隔。

| 编码 | 发送 / 送屏 | 平均 FPS | 最长间隔 |
| --- | --- | --- | --- |
| JPG 硬解 | 321 / 321 | 27.40 | 110 ms |
| Zstd RGB565 | 270 / 270 | 22.87 | 90 ms |
| Zstd RGB888 | 199 / 199 | 16.75 | 110 ms |
| DIVOOM 调色板 | 159 / 159 | 13.28 | 160 ms |

三轮并发测试中，JPG 均值分别为 24.00、27.40、24.76 FPS，Zstd RGB565 分别为 20.72、22.87、19.32 FPS。第三轮只复测这两种编码，JPG 送屏 289/289 帧，Zstd RGB565 送屏 229/229 帧。建议优先使用 JPG。DIVOOM 在一次早期联调中发生过 USB 超时，随后复测通过。UAC 回归检查了播放进度和缓冲区，未评估音质或录音。其他 LCD 尺寸已做模拟测试，Mac 与其他产品的 USB 硬件表现仍需实机验证。

## 开发与验证

开发环境使用 Node.js 24。首次安装开发依赖需要访问 npm。日常编辑和 USB 通讯均可断网运行。

```sh
npm ci
npm start
npm run devices
npm run mcp
npm test
npm run test:ui
./scripts/build-bulk.ps1
npm run build:win -- --publish never
```

Windows 源码构建 Bulk 助手需要 Visual Studio C++ 和 Windows SDK。在空的 `native-win` 目录上运行 `./scripts/build-bulk.ps1` 后再打包。同名文件已存在时请用 `-OutDir` 指定新的构建目录，核对后再更新发布文件。运行 `./test/uac-playback.ps1 -Seconds 66` 可向唯一的 Divoom 扬声器发送静音数据，期间在编辑器测试投屏。该测试检查播放进度和队列，不录音、不改音量。

Mac 请按对应架构安装依赖并构建 DMG。参考 [自动构建与验证](.github/workflows/installers.yml)。Windows 和两种 Mac 分别构建，安装包命名与更新器匹配。

### 维护者发布流程

1. 更新 package.json 和锁文件中的版本号，运行测试，核对三平台构建使用同一提交。确认 Mac 镜像校验、挂载、临时签名、编辑器和 MCP 测试均通过。
2. 从该提交的 GitHub Actions 下载三个产物。将 `Divoom-USB-Watchface-<版本>-win-x64-setup.exe`、`Divoom-USB-Watchface-<版本>-mac-arm64.dmg` 和 `Divoom-USB-Watchface-<版本>-mac-x64.dmg` 与 SHA256SUMS.txt 一起发布到同一 GitHub Release。也可先建指向该完整提交 SHA 的空草稿，再手动运行 [草稿附件工作流](.github/workflows/release-draft.yml)，填入构建运行 ID 和标签（如 v0.1.6）。该工作流只上传已验证的三个安装包及校验文件，正式发布前请复核摘要。
3. 发布后从 Releases API 读取公开元数据，将最近完整版本写入 main 分支的 `updates.json`。根节点为数组，保留 tag_name、draft、prerelease、published_at，以及每项 assets 的 name、state、size、digest 和 browser_download_url。文件名、仓库和下载地址必须匹配。`digest` 是 `sha256:` 加 64 位小写十六进制。更新前请逐个与本地文件比对。不要写入个人令牌、设备信息或私有链接。

以下固件集成测试需要配套 SDK 和 MSVC x64 开发者命令行或 C11 编译器。仓库不包含 JL 固件和 SDK，将路径换成实际 SDK 目录。

```sh
python test/run-native.py /path/to/sdk
python test/run-native.py /path/to/sdk --ui
```

加上 `--ui` 可启动隔离的 Electron 编辑器、MCP 客户端和本地代理，使用临时目录中的 C 测试程序验证创建、改名、更新、重读菜单索引和删除。测试副本不加载真实 HID 驱动。测试记录中的 Select 和 Refresh 只统计固件投递的事件，屏幕显示需要另行实测。

该测试将固件的 USB JSON 模块、cJSON 和 Base64 源码编译为主机测试程序。USB、存储和显示使用测试替身，数据仅写入临时目录。普通 `npm test` 未设置 `FACE_DRIVER` 时跳过该项。可通过 `DIAL_EXE` 指向 Windows 打包后的可执行文件，测试实际发布包的 UI 与 MCP。

源码模式下可使用如下本地 MCP 配置。设备发现优先调用 `watchface_list_devices`。连接多台设备时传入对应的 `deviceId`。创建和修改命令始终指向 `60000`。本地静态或动态底图由 `imagePath` 提供。

```json
{
  "mcpServers": {
    "divoom-usb": {
      "command": "node",
      "args": ["/absolute/path/to/mcp/server.cjs"]
    }
  }
}
```
