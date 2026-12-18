# Divoom USB Watchface Editor and Local MCP Server

**English** · [简体中文](README.zh-CN.md)

Design a watch face for your Tivoo Mini, save it to the device over USB, and read it back later to edit it. Use the desktop editor to arrange components and the local Model Context Protocol (MCP) server to automate updates. For example, you can change “Focus” to “Take a break” while an animated train keeps moving. On devices that support layers, the animation stays on the device throughout the update.

The editor and MCP server share a local queue. You can use both without an account or cloud service.

[Download for Windows x64, Apple Silicon, or Intel Mac](https://github.com/DivoomDevelop/divoom_bluetooth_device_usb_tool/releases) · [USB developer guide](#usb-json-v1-developer-guide) · [MCP tools](#mcp-tools) · [Build and test](#build-and-test)

## Getting started

1. **Install the app.** On Windows, run the x64 installer or launch `dist/win-unpacked/Divoom USB Watchface.exe` after a local build. On macOS, choose the arm64 DMG for Apple Silicon or x64 for Intel, open it, and drag the app to Applications. Windows test builds are unsigned. Mac test builds use ad hoc signatures and have not been notarized by Apple. Download from this repository and verify the checksums.
2. **Create a design.** Start with a built-in template (内置模板) or create a project under My Designs (我的设计). Import a background on the left and add components on the right. Drag components to position them, resize from the lower-right corner, and use the arrow keys for fine adjustments. Save Project (保存工程) writes to the local database. Exported JSON includes the original background, so keep the file on your computer.
3. **Send the design over USB.** The device needs firmware that supports the USB watch face protocol. The editor detects connected devices automatically. Use Refresh USB (刷新 USB) to scan again. Available actions depend on the hardware, canvas size, and reported capabilities. On the first transfer, the device assigns an ID. Later updates to the same project on that device reuse the ID. A successful transfer from either the editor or MCP immediately displays the updated face and preserves the startup face.
4. **Manage saved faces.** Under Device Watch Faces (设备表盘), you can read a face back, switch faces, delete one, or choose the startup face. Choose a replacement before deleting the startup face. If versions conflict, the device version takes precedence. The editor keeps your unsent edits as a separate local draft. The device stores processed assets and editing data.
5. **Connect an MCP client.** Click Copy MCP Configuration (复制 MCP 配置) and paste the JSON into your local MCP client. You can then close the editor. Repeat this step if you move the app. To keep inputs and results on your computer, choose a client and model that process them locally. The tools do not expose cloud discovery, publishing, cloud resets, or arbitrary command forwarding.

### Desktop updates

Installed builds check this repository’s GitHub Releases at startup, including prereleases. You can also check from the bottom bar. If GitHub rate-limits anonymous API requests, the app reads `updates.json` from this repository.

On Windows, confirm the download to start it. The app checks the installer size and SHA-256 against GitHub’s metadata after download and again before installation. Save your work and close any MCP clients using the app before confirming installation. On Mac, the app alerts you to a compatible update and opens its release page.

Editing works offline even if an update check fails. Update requests and downloads do not send projects, assets, or USB device information. Development builds skip automatic checks.

## Update text and colors with MCP

On firmware with `McpLayers`, call `watchface_get_local` to read face 60000. Edit text or component colors in the returned `itemList`, then pass the **complete list** to `watchface_patch_local`. Omit both `imagePath` and the top-level `color` to keep the animation. Setting a top-level `color` selects a solid background.

The first time you edit a legacy animation, the device extracts the JPEG sequence without overlaid text and saves it for reuse. The response field `backgroundBytes` reports how many background bytes were written.

## Stream video to the display

- Select a codec under Video Streaming (视频投屏), then open a local video. Only the picture is sent. Use the bottom bar to stop streaming.
- On Windows x64 with compatible firmware, the editor defaults to Bulk JPG with hardware decoding. Other options include Zstd RGB565, Zstd RGB888, and the experimental DIVOOM palette codec. Bulk sends custom JSON frames over the existing mass storage interface without reading or writing disk sectors. If the OS denies access, select HID. macOS currently supports HID only.
- In MCP, `codec` defaults to `hid`. Other values are `jpg`, `zstd565`, `zstd`, and `divoom`. Bulk requires `scale: 1` and uses the native LCD resolution reported by the device. JPG and palette encoding are lossy. Use `zstd565` to preserve RGB565 pixel values. Throughput varies with USB load and scene complexity.
- Call `watchface_video_frame` with `filePath` pointing to a local PNG, JPEG, or raw RGB565 file, or pass a single Base64 frame in `rgb565`. Pixels are in row-major order, high byte first. Wait for the response before sending the next frame.
- On Tivoo Mini, HID `scale` values 1, 2, and 4 correspond to 160 × 128, 80 × 64, and 40 × 32. Choose native size for detail or 40 × 32 for higher throughput. Recent firmware supports compression and delta frames. Frame rate depends on how much the picture changes. The editor can approximate small color changes. Raw MCP frames preserve RGB565 values exactly. Pass `deviceId` when sending consecutive raw frames to reuse the connection. MCP `holdMs` defaults to 5000 and accepts 100–30000 milliseconds.
- Call `watchface_stop_video` or let the frame expire to restore the previous display. Streaming does not store the video on the device or change the watch face version or startup settings.

## Troubleshoot USB connections

Device Watch Faces shows the current and startup IDs. You can keep saving projects locally while the device is offline. On reconnection, the editor tries to match the `DeviceId` selected in the current session. Select a different device manually. Reconnecting never sends a draft automatically.

Call `watchface_usb_status` for devices and diagnostics. Neither the editor nor the MCP server flashes firmware or resets the device.

| Status | Meaning |
| --- | --- |
| `OFFLINE` | No relevant HID interface is available. This alone cannot identify a power or cable problem. |
| `NO_FACE_HID` | The control interface is present, but the watch face interface is missing. |
| `HANDSHAKE_FAILED` | The watch face interface did not complete the handshake. |

`watchface_get_clock_state` returns `CurrentClockId`, `PowerOnClockId`, and `Items` merged across all pages. After an interrupted write, check the list and versions. Read back the face if needed before proceeding. The older `watchface_list_devices` and `watchface_clock_catalog` tools still return arrays.

## Rendering and file formats

- Hardware `343` uses a 160 × 128 canvas. The device draws live time and date components using font IDs. The desktop preview uses system fonts, so glyphs and line heights may differ. The editor composites static text and images into the background and retains their editable settings in the device project. On supported devices, MCP stores static content in a separate layer. Time components always appear above static content.
- The app imports local JPG, PNG, and GIF files. The device uses format 31, a sequence of JPEG frames. GIF timing uses the average frame delay. The encoder allows up to 255 frames, 12 MiB per processed file, and 100 KiB per frame. The [32-frame night train fixture](test/metro.cjs) was verified on hardware `343` at 100 ms per frame. Available storage depends on the device.
- The [USB developer guide](#usb-json-v1-developer-guide) describes the vendor-defined HID interface. Match VID 4C4A, Usage Page FF02, and Usage 02. Audio, mass storage, and consumer-control HID alone cannot transfer watch faces.
- The local broker serializes complete operations per device and exits when idle. After a disconnect, read back the device state before resuming. Test builds provide no network upload facility.

## USB JSON v1 developer guide

This guide covers the application commands used by the editor and MCP server. Watch face transfers, media controls, and USB audio can share one cable. Firmware upgrades use the manufacturer’s separate utility. Firmware flashing, disk sector access, and Bluetooth protocols are outside the scope of this guide.

| Channel | Tivoo Mini interface | Purpose |
| --- | --- | --- |
| Vendor-defined HID | VID 0x4C4A, PID 0x5455, MI_04, Usage Page 0xFF02, Usage 0x02 | Handshake, watch faces, video, control, and status. Interrupt OUT 0x04 and IN 0x84 |
| MSC Bulk | MI_00, OUT 0x01 and IN 0x81 | Vendor-specific Bulk-Only Transport (BOT) command for Windows video. Must belong to the same device as the HID interface |
| USB Audio Class (UAC) | MI_01 audio function | OS-managed audio streams. Video uses a separate interface |
| Consumer-control HID | MI_05 | System media keys. Do not send watch face commands to this interface |

### 1. Connect and identify the device

Enumerate by VID, Usage Page, and Usage, then open the target HID path. Repeat the handshake after every reconnect and confirm the returned `DeviceId`. Never replay a write based on enumeration order. If you open the HID interface directly, first close other programs that might own it. To share a device with the editor, use the local broker shown in the [read-only example](#6-handle-errors-and-read-device-state).

- Encode one JSON object as UTF-8, append LF (0x0A), split into 64-byte reports, and zero-pad the last report. With Node HID, prefix each write with report ID 0 for a total of 65 bytes. Read 64 bytes of payload. If a 65-byte read starts with zero, remove the report ID. Strip trailing padding from each report, assemble through LF, and only then decode UTF-8.
- Keep one request in flight per device. Include `Protocol: 1`, a nonempty string `RequestId` of up to 48 bytes, and `Command`. Incrementing decimal strings work well for request IDs. After the handshake, also include the integer `DeviceId` and `Client` (`Editor` or `MCP`). Field names are case-sensitive. Keep ordinary requests within 2048 bytes and use the negotiated limits for video.
- Standard responses echo the protocol, command, request ID, and device ID. `ReturnCode=0` means success. A value of 409 indicates a version conflict. For other failures, inspect `Error`. Match the response to the request before continuing. The tool waits up to 5 seconds for a response. The fast video acknowledgment is the only compact response.
- The IDs and versions below are examples. Use the actual values returned by your device. Send each object on one line without extra blank lines.

**Handshake request**

```json
{"Protocol":1,"RequestId":"1","Command":"Device/GetHardwareVersion"}
```

**Example response**

```json
{"Protocol":1,"RequestId":"1","Command":"Device/GetHardwareVersion","ReturnCode":0,"DeviceId":123456,"Model":"Tivoo Mini","Hardware":343,"Software":343013,"CanvasWidth":160,"CanvasHeight":128,"ScreenCount":1,"MaxJsonBytes":8704,"MaxChunkBytes":768,"VideoChunkBytes":6144,"ClockSchema":1,"ComponentSet":"TivooMiniV1","McpClockId":60000,"ToolClockMin":60001,"ToolClockMax":69999,"AssetFormats":[31],"Capabilities":["LocalClock","Animation","FontList","ClockSelect","PowerOnClock","Brightness","ScreenPower","McpLayers","Video565","VideoRuns","VideoAck","BulkJpeg1","BulkDivoom32","BulkZstd"]}
```

`CanvasWidth/CanvasHeight` define the watch face canvas. For video, use the first available pair in this order.

1. `LcdWidth/LcdHeight`
2. `ScreenWidth/ScreenHeight`
3. `CanvasWidth/CanvasHeight`

The first two pairs are optional extensions for compatible products. Current Tivoo Mini firmware reports the canvas dimensions. Video supports one screen with positive integer dimensions up to 4096 per side. The app preserves the aspect ratio, centers the image, and fills unused space with black. For unknown hardware, negotiate capabilities. Enable watch face writes only when the component set, asset format, and protocol are compatible.

### 2. Query and control the device

The tables list fields in addition to the common request fields. Start a paginated query with `Cursor: 0`. Pass the returned `NextCursor` as the next `Cursor`. Stop when it is absent or zero. Each nonzero cursor must advance.

| Command | Additional request fields | Successful response or behavior |
| --- | --- | --- |
| `Device/GetHardwareVersion` | None | Hardware, screen, protocol, and capabilities as shown above |
| `Device/GetLocalClockList` | Cursor | Items contain ClockId and, for local faces, Version. Also returns CurrentClockId and PowerOnClockId |
| `Device/GetLocalFontList` | Cursor | Items is an array of font IDs |
| `Device/GetLocalDisplayStatus` | None | Debug firmware reports the current and startup faces, UpMs, BootFlags, ResetSource, Frames, BlackFrames, WhiteFrames, WaitOverlays, and video counters |
| `Channel/SetClockSelectId` | ClockId | Displays an existing face and returns ClockId. The startup setting stays unchanged |
| `Channel/SetPowerOnClockId` | ClockId | Editor only. ID 60000 is ineligible. Returns PowerOnClockId and ClockId |
| `Sys/GetBrightness` | None | Brightness |
| `Channel/SetBrightness` | Brightness, integer 0–100 | Brightness |
| `Channel/GetOnOffScreen` | None | OnOff |
| `Channel/OnOffScreen` | OnOff, 0 for off or 1 for on | OnOff |

**Read the first page of watch faces**

```json
{"Protocol":1,"RequestId":"2","Command":"Device/GetLocalClockList","Client":"Editor","DeviceId":123456,"Cursor":0}
```

**Set brightness to 65**

```json
{"Protocol":1,"RequestId":"3","Command":"Channel/SetBrightness","Client":"MCP","DeviceId":123456,"Brightness":65}
```

### 3. Synchronize projects and commit writes

MCP manages ID `60000`. The device assigns IDs `60001`–`69999` to editor projects. You can query and select built-in faces. Identify a revision by `(DeviceId, ClockId, Version)` and track versions separately for each device.

| Command | Request fields | Response and constraints |
| --- | --- | --- |
| `Device/GetLocalClockInfo` | ClockId. MCP can add LayoutOnly=1 | Version, projectSize, projectCrc, bgSize, and bgCrc. MCP also receives Layered and FrameCount. If Compact=true, add Compact=1 when reading project |
| `Device/ReadClockChunk` | ClockId, Version, AssetId, Offset, Length | AssetId is project or bg. Data is Base64. NextOffset is the next byte position. Verify the declared size and CRC32 after assembly |
| `Device/BeginClockWrite` | Mode, ClockId, OperationId, BaseVersion, TotalBytes, plus asset sizes and checksums | Returns the assigned ClockId and TransferId. The device keeps one write transaction at a time |
| `Device/WriteClockChunk` | Transaction fields, AssetId, Offset, Length, Data | Start each asset at offset 0. Finish one asset before starting the next. Require NextOffset=Offset+Length |
| `Device/CreateLocalClock` | Transaction fields | Commits Create, returns ClockId and Version, and displays the new face |
| `Device/PatchLocalClockInfo` | Transaction fields | Commits Update, keeps the ID, and displays the updated face |
| `Device/AbortClockWrite` | Transaction fields | Cancels an uncommitted write |
| `Device/GetOperationStatus` | ClockId, OperationId | Returns Version and Committed. The latter indicates whether this operation produced the current version. Query it after a commit timeout |
| `Device/DeleteLocalClock` | ClockId, BaseVersion | Only editor-created faces can be deleted. Replace the startup face before deleting it |

The transaction fields are `ClockId`, `TransferId`, and `OperationId`. Generate a fresh 32-character UUID without hyphens for each operation. For `Create`, the editor sends `ClockId=0` and MCP sends `60000`. Both send an empty `BaseVersion`. For `Update`, send the existing ID and current version. After Begin, use the returned ID and TransferId.

Count bytes before Base64 encoding. Use unsigned IEEE CRC32, available in Node.js 24 as `zlib.crc32(buffer)`. The chunk limit is `MaxChunkBytes`, currently 768. On `VERSION_CONFLICT`, read the device revision again, use it as the authoritative version, and keep the local draft.

Write the assets in the order below. In the Begin request, append `Size` and `Crc` to each asset name, as in `projectSize` and `projectCrc`. `TotalBytes` is the sum of the sizes of the assets sent in this transaction.

1. **project** is UTF-8 JSON containing w, h, name, description, frames, color, delay, and items. The name must be 1–40 bytes. A project supports up to 32 components. The frames array contains processed JPEG data URLs. The project and background each have a 12 MiB limit.
2. **bg** uses format 31. The six header bytes are decimal 31, frame count (1–255), the high and low bytes of the delay in milliseconds, height divided by 16, and width divided by 16. Both dimensions must be multiples of 16. The delay ranges from 1 to 65535 ms. Each frame starts with a four-byte big-endian length followed by up to 100 KiB of JPEG data.
3. **config** is UTF-8 JSON of up to 8192 bytes. An example is `{"Name":"Time","ItemList":["0,32,160,48,4,3,1,2,FFFFFF,000000,0,"]}`. The comma-separated fields are x, y, width, height, type, device alignment, separator, font, foreground color, background color, a reserved value, and a trailing empty field. Editor alignment values 1, 2, and 3 mean left, right, and center. They map to device values 4, 5, and 3 respectively. Types 1–9 are seconds, minutes, hours, hours and minutes, hours with minutes and seconds, English weekday, year, day of the month, and month. Type 12 is weekday, 15 is AM/PM, and 153 is year/month/day. Query the device for supported fonts.
4. **ink** applies only to MCP transactions with `McpLayers`. Add Layers, FrameCount, Delay, inkSize, and inkCrc to Begin. Each nontransparent pixel occupies five bytes, consisting of its row-major pixel index (16-bit big-endian), RGB565 value (16-bit big-endian), and alpha byte. With no overlay, set size and CRC to 0 and omit empty chunks. `Layers=New` writes a background. A solid fill uses FrameCount=0 and one background frame. `Layers=Reuse` keeps the original FrameCount. Omit bg, bgSize, and bgCrc and write the project, configuration, and updated overlay. See [media encoding](shared/media.cjs) and [write transactions](shared/protocol.cjs).

### 4. Stream frames over HID

| Command | Request fields | Response |
| --- | --- | --- |
| `Device/PutVideoFrame` | Every chunk includes FrameId, Offset, Length, and Data. The first also includes Scale, HoldMs, and Crc, with optional RunBytes and Prev | NextOffset on each response and Accepted=true on the final chunk |
| `Device/StopVideo` | None | Stops HID or Bulk video and restores the display without changing the watch face version |
| `Device/StartBulkVideo` | Token, HoldMs | Echoes Token and returns MaxBytes. See the next section |

- Use a new 32-character `FrameId` for each frame. `Scale` must be 1, 2, or 4 and divide both dimensions evenly. `HoldMs` ranges from 100 to 30000. Send big-endian RGB565 pixels from left to right and top to bottom. Red, green, and blue pixels encode as `F800 07E0 001F`. Decoded frame size in bytes is LCD width × height × 2 ÷ Scale².
- Calculate `Crc` over the **entire reconstructed frame**. Offsets and lengths refer to the transmitted payload before Base64 encoding. Normally, split the frame at `MaxChunkBytes`. When the device advertises `VideoRuns` and supplies `VideoChunkBytes`, video chunks can be up to 6144 bytes, subject to `MaxJsonBytes`. Base64-encode each chunk independently.
- With `VideoRuns`, you can send compressed frames. `RunBytes` gives the compressed length. The top two bits of each control byte encode the operation. Add one to the low six bits for the pixel count. If the low six bits equal 63, read the actual count from the next two bytes in big-endian order. Operation 0 copies literal pixels, 1 repeats the following color, 2 keeps pixels at the same position in the previous frame, and 3 copies the row above in the current frame. Operation 2 requires `Prev` to identify the previous frame of the same dimensions by its `FrameId`. On `NEED_KEY`, send a self-contained frame. See [video.cjs](shared/video.cjs).
- With `VideoAck`, set `Quick=1` on each chunk. For a `RequestId` of at most 10 characters, a compact success response looks like `{"V":1,"I":"4","D":123456,"N":768,"A":0}`. The fields represent acknowledgment version, request ID, device ID, next offset, and frame completion. Errors still use the standard response.

### 5. Stream video over USB Bulk on Windows

Use Bulk only if the device advertises the requested codec and the HID and storage interfaces share a serial number. The [Windows helper](scripts/bulk-win.cpp) targets the Tivoo Mini BR28 UDISK on MI_00, LUN 0. Products with other USB identifiers require transport support. Use HID if available or if the OS denies Bulk access. Never issue standard disk write commands.

1. Send `Device/StartBulkVideo` over HID. Choose a random positive integer `Token` up to 2147483647. Verify the echoed Token and the returned MaxBytes. Start a new session after reconnecting. Increment `Seq` from 1.
2. Use a USB Mass Storage BOT vendor command in the OUT direction. In the 16-byte command descriptor block (CDB), set byte 0 to 0xC9, bytes 2–5 to the four-byte big-endian Token, and bytes 10–15 to ASCII `DVJPG1`. Zero the remaining bytes. On Windows, issue `IOCTL_SCSI_PASS_THROUGH_DIRECT`. The driver handles BOT framing and status.
3. Send one UTF-8 JSON object containing DeviceId, Token, Seq, Fmt, Crc, and Data. Base64-encode one compressed frame as Data. Compute Crc over the encoded frame bytes before Base64. Pad the JSON with spaces and end with LF, rounding the total up to a multiple of 512 bytes. Respect the negotiated maximum, currently 63488 bytes. The encoded frame can contain at most 47100 bytes before Base64. The 512-byte alignment is an application convention and does not change the USB endpoint packet size.
4. The device decodes frames asynchronously. Query `Device/GetLocalDisplayStatus` over HID. BulkRx counts queued frames, BulkDrop counts drops, and JpegBad counts processing failures. JpegHw, Zstd, and Divoom count decodes by codec. Estimate LCD FPS as `(change in LcdVideo - 1) × 1000 / (LcdLastMs - LcdFirstMs)`. You need at least two frames and a nonzero interval. LcdMaxGap is in milliseconds. A successful transfer does not guarantee that the LCD received the frame.
5. Finish with `Device/StopVideo`. After a timeout, stop streaming, rediscover the device, and confirm its ID and video capabilities before starting again. The tool does not automatically replay unacknowledged writes.

| Fmt | Capability / MCP codec | Encoded data |
| --- | --- | --- |
| 1 | BulkJpeg1 / jpg | Baseline JPEG with hardware decoding. The default limit is 12000 bytes. The host adjusts quality according to the encoded size |
| 2 | BulkDivoom32 / divoom | Experimental 32 × 32 indexed-color I-frames, ordered left to right and then top to bottom. Both LCD dimensions must be multiples of 32 |
| 3 | BulkZstd / zstd | Zstd-compressed RGB triplets. If the result exceeds 47100 bytes, the host tries Fmt 4 |
| 4 | BulkZstd / zstd565 | Zstd-compressed big-endian RGB565. The decoded size is width × height × 2 bytes |

A DIVOOM tile starts with `AA | total tile length u16LE | delay 40 u16LE | 03 | color count N | 00`. The encoder uses palettes of 2, 4, 8, or 16 colors. Each palette entry is three bytes, with a big-endian RGB565 value followed by zero. Pack the 1024 pixel indices consecutively, using log₂(N) bits per index, least significant bits first. See [bulk-encode.cjs](shared/bulk-encode.cjs).

### 6. Handle errors and read device state

| Error | Recommended action |
| --- | --- |
| BAD_JSON, BAD_PROTOCOL, BAD_COMMAND | Check the line ending, RequestId, command spelling, and protocol version |
| DEVICE_NOT_READY, DEVICE_MISMATCH, INDEX_UNAVAILABLE | Stop writing, repeat the handshake, and verify the device ID |
| READ_ONLY, NOT_FOUND, CHANGE_BOOT_FIRST | Check the client role, face ID, and startup face |
| VERSION_CONFLICT, STALE_TRANSFER | Check the catalog and version before starting another transaction |
| BAD_RANGE, BAD_OFFSET, BAD_DATA, CRC_FAILED | Verify chunk order, Base64, and CRC over the bytes. Abort an uncommitted write |
| BAD_SIZE, BAD_FORMAT, BAD_LAYERS, BAD_FRAME_COUNT, NO_BACKGROUND | Check asset headers, components, frame count, and background reuse conditions |
| NO_SPACE, ID_EXHAUSTED, NO_MEMORY, BUSY | Check storage, IDs, and active sessions. Never delete user faces automatically |
| FILE_MISSING, READ_ERROR, WRITE_FAILED, COMMIT_FAILED | Stop and read back the state. Use GetOperationStatus after a commit timeout |
| BAD_FRAME, STALE_FRAME, BAD_RUN, NEED_KEY, DISPLAY_NOT_READY | Discard the incomplete frame. Send a self-contained frame or stop streaming |

**Read-only example.** After installing the dependencies, save this code as `probe-example.cjs` in the repository root and run `node probe-example.cjs`. It reads the device profile and catalog without changing the display. See [client.cjs](shared/client.cjs), [service.cjs](shared/service.cjs), and [hid.cjs](shared/hid.cjs) for the underlying calls.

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

## MCP tools

The server uses stdio. Every tool accepts an integer `deviceId`. Specify it when multiple devices are connected. **Prefix each name below with `watchface_`.** On success, parse the JSON in `content[0].text`. Check `isError` for failures. Use MCP `tools/list` or see [server.cjs](mcp/server.cjs) for the full input schemas.

| Tool names without the prefix | Arguments and purpose |
| --- | --- |
| list_devices, usb_status, get_device_info | List devices, diagnose connections, and read hardware and canvas information |
| get_clock_state, clock_catalog, get_store_market_list | Read current and startup IDs, list device faces, and list local faces available for selection |
| get_fonts_local, font_catalog, disp_catalog | Query device fonts, the font catalog, and component types |
| template_search, layout_suggest | Filter templates with query. Pass deviceId for a layout based on the actual canvas |
| get_local | Read Version, frameCount, and itemList for 60000, omitting image bytes |
| create_local_clock, patch_local | Create, replace, or update 60000. Accepts name, color, imagePath, and itemList. A supplied itemList replaces the entire list |
| set_clock_select | Select an existing clockId |
| get_brightness, set_brightness | Read brightness or set brightness to an integer from 0 to 100 |
| get_screen_status, onoff_screen | Read screen state or set onOff to 0 or 1 |
| video_frame, stop_video | Send a frame using the [video parameters](#stream-video-to-the-display) or stop streaming to restore the previous display |
| protocol_quick_reference | Read the offline usage guide |

The read-only resources are `divoom://usb/guide`, `divoom://usb/components`, and `divoom://usb/templates`.

**Example MCP tool call.** This replaces the component list on face 60000 while preserving its background. Create that face first, substitute the actual device ID, and verify that the example font and dimensions are supported.

```json
{"name":"watchface_patch_local","arguments":{"deviceId":123456,"itemList":[{"type":"text","x":4,"y":4,"w":152,"h":24,"text":"Focus","color":"#FFCC55","align":3,"font":2},{"type":4,"x":0,"y":38,"w":160,"h":54,"font":2,"color":"#FFFFFF","align":3}]}}
```

## Test coverage

For version 0.1.6, the Windows x64 editor played a local 12-second train clip at 30 FPS while continuously streaming silence to Tivoo Mini over UAC. The table shows one full comparison at the native 160 × 128 resolution. The LCD driver counts frames sent to the display. Codec, source material, and host scheduling affect timing. Average FPS does not guarantee a fixed frame interval.

| Codec | Frames sent / displayed | Average FPS | Longest gap |
| --- | --- | --- | --- |
| Hardware JPEG | 321 / 321 | 27.40 | 110 ms |
| Zstd RGB565 | 270 / 270 | 22.87 | 90 ms |
| Zstd RGB888 | 199 / 199 | 16.75 | 110 ms |
| DIVOOM palette | 159 / 159 | 13.28 | 160 ms |

**Start with JPG for video.** Across three concurrent audio and video tests, JPG averaged 24.00, 27.40, and 24.76 FPS. Zstd RGB565 averaged 20.72, 22.87, and 19.32 FPS. The third run tested only those two codecs. All 289 JPG frames and all 229 Zstd RGB565 frames reached the LCD driver. DIVOOM experienced one USB timeout during early testing and passed subsequent runs.

The UAC regression test checked playback progress and buffer availability. It did not assess audio quality or microphone recording. Tests for other LCD sizes used simulated devices. USB operation on Mac hardware and on other device models still needs physical testing.

## Build and test

Use Node.js 24. Installing dependencies requires access to npm. Routine editing and USB communication work offline.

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

### Platform builds

- **Windows.** The last two commands above are for Windows. Building the Bulk helper requires Visual Studio C++ and the Windows SDK. Run `./scripts/build-bulk.ps1` with an empty `native-win` directory before packaging. If build outputs already exist, use `-OutDir` to build in a fresh directory, verify the result, and then update the helper used for packaging. To test concurrent playback, connect a single Divoom speaker, run `./test/uac-playback.ps1 -Seconds 66`, and stream video in the editor. The test sends silence and checks playback progress and the buffer queue. It does not record audio or change the volume.
- **macOS.** Install dependencies and build the DMG for the target architecture. The [build and verification workflow](.github/workflows/installers.yml) builds Windows and both Mac architectures separately. Keep the installer names consistent with the updater.

### Release checklist for maintainers

1. Update the version in `package.json` and the lockfile. Run the tests and verify that all three builds use the same commit. Check that both DMGs pass image verification, mounting, ad hoc signature checks, editor tests, and MCP tests.
2. Download the three GitHub Actions artifacts for that commit. Publish `Divoom-USB-Watchface-<version>-win-x64-setup.exe`, `Divoom-USB-Watchface-<version>-mac-arm64.dmg`, `Divoom-USB-Watchface-<version>-mac-x64.dmg`, and `SHA256SUMS.txt` in one GitHub Release. Alternatively, create an empty draft targeting the full commit SHA, then run the [draft attachment workflow](.github/workflows/release-draft.yml) manually with the build run ID and tag, such as `v0.1.6`. It uploads the three verified installers and their checksum file. Review the digests before publishing.
3. Once published, read the public metadata from the Releases API and write the latest complete release to `updates.json` on `main`. The root is an array. Keep tag_name, draft, prerelease, published_at, and the assets array. Each asset needs name, state, size, digest, and browser_download_url. The filename, repository, and URL must match. Each `digest` consists of `sha256:` followed by 64 lowercase hexadecimal characters. Compare every digest with its local file before updating the index. Keep personal tokens, device information, and private links out of the file.

### Firmware integration tests

These tests require a compatible SDK and either an MSVC x64 developer shell or a C11 compiler. This repository does not include the JL firmware or SDK. Substitute your actual SDK path.

```sh
python test/run-native.py /path/to/sdk
python test/run-native.py /path/to/sdk --ui
```

Use `--ui` to launch an isolated Electron editor, MCP client, and local broker. A C test program in a temporary directory checks creation, renaming, updates, menu index readback, and deletion. This test copy does not load the real HID driver. Select and Refresh counters track events posted by the firmware. Check the physical display separately.

The test compiles the firmware USB JSON module, cJSON, and Base64 sources into a host executable. It uses test doubles for USB, storage, and display and writes data only to a temporary directory. A normal `npm test` run skips this test unless `FACE_DRIVER` is set. Set `DIAL_EXE` to a packaged Windows executable to test the release build’s UI and MCP server.

### Run the MCP server from source

Use the following local client configuration with an absolute path to the server. Start discovery with `watchface_list_devices`. Pass the appropriate `deviceId` when multiple devices are connected. Creation and updates always target `60000`. Use `imagePath` for a local static or animated background.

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
