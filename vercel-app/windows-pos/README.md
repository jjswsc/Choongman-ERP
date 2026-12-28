# Choongman POS Windows Shell

Windows 설치형 하이브리드 POS 셸(Electron)입니다.

## 인쇄 레이아웃 (영수증·주방) 확정본

웹 POS와 **같은** HTML/CSS는 `vercel-app` 에서 만들어지고, 하이브리드는 Electron이 그걸 인쇄한다. **여백·그리드·`main.js` 인쇄 옵션까지 한곳에 적어 둔 문서**는 저장소 **`.cursor/rules/pos-print-layout-baseline.mdc`** 이다 (웹·하이브리드 공통 기준).

## 런타임 설정

기본 설정 파일: `runtime-config.json`

## LinkPOS / EDC (RS232)

Windows POS를 실행하면 **LinkPOS 브리지가 자동으로 함께 시작**됩니다. PowerShell/`npm start`를 따로 켤 필요 없습니다.

`runtime-config.json` 예시:

```json
"linkpos": {
  "enabled": true,
  "httpPort": 18181,
  "serialPath": "COM3",
  "baudRate": 9600,
  "responseTimeoutMs": 120000
}
```

- Device Manager에서 EDC COM 포트를 확인한 뒤 `serialPath`만 매장별로 맞춥니다.
- 메뉴 **LinkPOS bridge status…** 로 연결 상태를 확인할 수 있습니다.
- 끄려면 `"enabled": false`.

(구버전 수동 브리지 `linkpos-bridge` / PowerShell 테스터는 개발·진단용으로만 쓰면 됩니다.)

**매장 적용 (간단):** POS 메뉴 → **EDC / LinkPOS setup…** → COM 포트 선택 → 저장. JSON을 직접 편집할 필요 없습니다.

---


- **설치본(NSIS·포터블)**: `electron-builder` 가 `app.asar` 안에 이 파일을 **항상 포함**합니다(`package.json` → `build.files`). 별도로 복사할 필요 없이 설치되어 있습니다.
- **첫 실행 시**: `userData` 아래 `runtime-config.json`이 없으면(또는 0바이트) 번들을 복사하거나 기본 JSON을 씁니다.
- **기본 userData (권장)**: Electron **AppData** (`%APPDATA%\choongman-pos-windows\` 또는 Omni는 `omnifoodtech-pos-windows\`) — **NSIS 업데이트해도 프린터·메인 설정이 유지**됩니다.
- 예전처럼 설치 폴더 `resources\choongman-pos-user-data`에 두려면 `WINDOWS_POS_USER_DATA=resources` (업데이트 시 초기화될 수 있어 **비권장**).
- 앱 시작 시 레거시 `resources\…` / 다른 브랜드 AppData / `%APPDATA%\cm-erp-pos-settings\runtime-config-backup.json` 에서 프린터·Partitions(메인 단말)를 **자동 복구**합니다.
- `CM_POS_USE_DEFAULT_USERDATA=1`은 하위 호환용(기본이 이미 AppData).

### Windows에서 파일이 안 보일 때 (검색 안 됨)

- 탐색기·시작 메뉴 검색은 **`AppData\Roaming` 아래를 잘 안 잡을** 수 있습니다. **앱을 한 번이라도 실행한 뒤**에는 위 자동 복사로 사용자 파일이 생깁니다.
- 셸은 두 곳을 **병합**합니다: (1) 설치된 앱(번들) (2) **사용자 덮어쓰기** — 매장에서 고치는 건 보통 (2)입니다.

**AppData는 필수가 아님.** Windows에서 권한·백업에 맞는 **기본 위치**로 Roaming을 쓰는 것뿐입니다. 전부 다른 폴더(예: `D:\cm-pos\data`)에 두려면 **앱이 처음 뜨기 전**에 환경 변수로 지정합니다.

- `WINDOWS_POS_USER_DATA` 또는 `CM_POS_USER_DATA` = **폴더** 절대/상대 경로(이름 기준). 이 경로가 Electron `userData` 루트가 되며, 그 아래 `runtime-config.json`·캐시·세션이 같이 갑니다.
- (위 미지정·Windows 설치 본) **기본**: `%APPDATA%\<app-name>\` (Electron 기본) — 업데이트해도 유지
- `WINDOWS_POS_USER_DATA=resources` = 예전 `%ProgramFiles%\…\resources\choongman-pos-user-data\` (업데이트 시 초기화될 수 있음)
- `CM_POS_USE_DEFAULT_USERDATA=1` / `WINDOWS_POS_USE_DEFAULT_USERDATA=1` = 하위 호환(기본과 동일하게 AppData)
- `portable` / `next-to-exe` / `beside-exe` = **실행 파일 옆** `choongman-pos-user-data` 폴더(포터블·UAC 없는 경로 권장). `Program Files` 밑 설치본이면 쓰기 실패할 수 있어, 그때는 `D:\…` 등으로 `WINDOWS_POS_USER_DATA`를 쓰는 것이 낫습니다.

(바로가기·배치 파일에서 `set WINDOWS_POS_USER_DATA=...` 후 `Choongman POS.exe` 실행 등으로 적용할 수 있습니다.)

**사용자 덮어쓰기 경로(기본, `package.json`의 `name`이 `choongman-pos-windows`일 때):**

`%APPDATA%\choongman-pos-windows\runtime-config.json`  
→ 전체 예: `C:\Users\<사용자이름>\AppData\Roaming\choongman-pos-windows\runtime-config.json`

PowerShell에서 폴더를 바로 엽니다:

```powershell
explorer $env:APPDATA\choongman-pos-windows
```

여기에 아직 없으면 **POS를 한 번 실행**하거나, 수동으로 `windows-pos/runtime-config.example.json`과 같은 내용의 파일을 만들면 됩니다.

**참고:** 개발 중 `electron .`로 띄운 경우에도 동일하게 `AppData\Roaming\choongman-pos-windows`를 씁니다. 제품명만 다른 빌드(OmniFoodTech 등)는 `%APPDATA%` 아래 **앱 이름 폴더**가 다를 수 있으니, 해당 PC에서 위 `explorer`로 `Roaming`을 열어 폴더명을 확인하세요.

- `posUrl`: POS 접속 URL
- `allowedOrigin`: 허용 오리진(외부 이동 차단 기준)
- `localUi`: 기본 `false`. `true`이면 클라우드 origin을 유지한 채 POS 화면 묶음을 이 PC에 캐시해, 인터넷 없이 재실행해도 로그인·터미널이 열린다. 첫 실행은 온라인이 필요하다. 문제 시 `false`로 되돌리고 POS를 재시작한다. 영업 중 강제 전환은 하지 않는다.
- `lanHub`: 메인 POS LAN 허브(포트 17881). 생략 시 `localUi`와 같다. 홀 태블릿은 인터넷이 없을 때 메뉴의 LAN hub 주소로 연다.
- 로컬 모드로 바꾸기 전, 해당 기기에서 오프라인 큐가 남아 있으면 **온라인에서 전송을 끝낸 뒤** 전환한다. 영업 중 플래그를 바꾸지 않는다.
- `kiosk`: `1`(기본) 키오스크 / `0` 일반창
- `posLiveBlankPollMs`: 영업 중 흰 화면 검사 간격(ms). 기본 **5000**. 연속 2회 비어 있으면 **온라인**일 때는 Clear Cache 후 새로고침, **오프라인**일 때는 캐시로 다시 연다(캐시를 지우지 않음). 3분에 3번 넘으면 `offline.html`(터치 가능한 다시 시도)로 떨어진다. Windows POS는 서비스워커로 오프라인 셸을 유지한다. 배포 직후 JS 섞임은 CacheFirst(해시 JS)와 오프라인 시 캐시 비우기 금지로 막는다.
- `uiLang`(0.1.23+): POS 웹 UI 언어(`cm_lang`)를 `runtime-config.json`에 동기화. `offline.html`이 한국어 고정이 아니라 해당 언어(th/en/…)로 표시된다. 웹 배포(LangProvider→`setUiLang`) + Windows POS 재설치가 모두 필요하다.
- 설치본은 Windows 로그인 시 **Choongman POS 자동 실행**. 끄려면 `WINDOWS_POS_OPEN_AT_LOGIN=0`.
- 렌더러가 죽거나 창이 예상 밖으로 닫히면 셸이 창을 다시 연다. 메뉴 **Quit** 으로만 종료.
- `updateManifestUrl`: 업데이트 매니페스트 URL (`latest-choongman.json` 충만 / `latest.json` Omni)
- `printHtmlSettleMs`: HTML을 숨김 창에 `loadFile`한 뒤 `print` 전 대기(ms). 기본 **260**, 범위 **80~5000**(`main.js`의 `readConfigInt`). 너무 짧으면 무인쇄 실패·대화상자 폴백이 늘 수 있어 실패 시 내부 백오프로 보완.
- `postHtmlPrintSpoolFlushMs`: HTML 인쇄 후 ESC/POS 절단 전 스풀 안정화 대기(ms). 기본 **350** (주방 등).
- `postHtmlPrintSpoolFlushMsReceipt`: 영수증·홀·QR role 전용. 기본 **450** (QR 비트맵 직후 Zywell 등 RAW 절단 유실 완화).
- `receiptCutWaitForPrintJobMs` / `WINDOWS_POS_RECEIPT_CUT_WAIT_MS`: 영수증 인쇄가 2.2초 안에 드라이버 콜백을 못 받아 먼저 반환된 경우, RAW 절단을 보내기 전 HTML 작업 완료를 기다리는 상한(ms). 기본 **8000**. (기다리지 않으면 절단이 전표보다 먼저 나가 QR 전표가 "가끔 안 잘림")
- `printHtmlQueueGapMs`: 하이브리드 셸 인쇄 큐의 작업 간 최소 간격(ms). 기본 **80**.
- `printHtmlSilentRetryCount`: 무인쇄 실패 시 **동일 HTML** 재시도 횟수(기본 **1** → 최대 2번 인쇄). **주방전**에만 적용. **홀 주문서·결제 영수증**(`printRole: receipt`)은 용지 부족 시 1차가 나갔는데 실패로 잡히면 2장이 나갈 수 있어 **재시도·드라이버 기본값 2차 자동 인쇄를 하지 않음** — 실패 시 인쇄 대화상자로만 넘어감.
- `print.silent`: `true`(기본)이면 영수증·주방 HTML 인쇄도 **무인쇄 우선**. `false`이면 **항상 인쇄 대화상자**가 먼저 뜸.
- `print.deviceName`: 무인쇄·빠른 인쇄에 쓸 프린터 이름. Windows **정확한 표시 이름**과 일치해야 무인쇄 성공률이 높음 (비우면 Windows 기본 프린터).
- **ESC/POS 절단(무인쇄 RAW)**: `WINDOWS_POS_PRINT_ESC_POS_CUT=0`이면 종류와 관계없이 절단 안 함. 그 외에는 종류별로 `print` 또는 환경 변수로 지정:
  - `print.escPosCutAfterKitchenHtml` / `WINDOWS_POS_ESC_POS_CUT_AFTER_KITCHEN_HTML` (기본 `true`)
  - `print.escPosCutAfterHallOrderHtml` / `WINDOWS_POS_ESC_POS_CUT_AFTER_HALL_ORDER_HTML` (기본 `true`) — 터미널·주문 화면 **홀 주문서**
  - `print.escPosCutAfterPaymentReceiptHtml` / `WINDOWS_POS_ESC_POS_CUT_AFTER_PAYMENT_RECEIPT_HTML` (기본 `true`) — **결제 영수증**
  - (호환) 예전 단일 `printEscPosCutAfterReceiptHtml` / `WINDOWS_POS_ESC_POS_CUT_AFTER_RECEIPT_HTML` — 웹에서 `printReceiptKind`를 안 보낼 때만 적용.

운영 시에는 `runtime-config.example.json`을 복사해 값을 채운 뒤 빌드합니다.

## 브랜드 (내부 vs 판매)

| 구분 | `build-windows-pos.ps1` | 아이콘 소스 | 설치·바로가기 표시 이름 |
|------|---------------------------|-------------|-------------------------|
| 내부(충만) | `-Brand choongman` 또는 생략 | `assets/brand/choongman-logo.png` | `Choongman POS` (`package.json`) |
| 판매(OmniFoodTech) | **`-Brand omnifoodtech`** | `public/omnifoodtech-icon.svg` → 래스터 후 ICO | 기본 **`OmniFoodTech POS`** (`-ProductName`으로 변경 가능) |

판매용은 루트에서 `npm install`로 `sharp`가 있어야 SVG→PNG 래스터 스크립트가 동작합니다.

## 환경변수 (선택)

- `WINDOWS_POS_URL`: POS 접속 URL (예: `https://your-domain.com/pos/login`)
- `WINDOWS_POS_KIOSK`: `1`(기본) 이면 키오스크 모드, `0`이면 일반 창 모드
- `WINDOWS_POS_OPEN_AT_LOGIN`: `1`(설치본 기본) Windows 로그인 시 POS 자동 실행 / `0`이면 끄기
- `WINDOWS_UPDATE_MANIFEST_URL`: 업데이트 매니페스트 URL
- `WINDOWS_POS_AUTO_UPDATE`: `1`(기본) 자동 업데이트 체크 / `0` 비활성
- `WINDOWS_POS_PRINT_SILENT`: `1`(기본과 동일) 무인쇄 우선 / `0`이면 HTML 인쇄 시 대화상자를 먼저 시도
- `WINDOWS_POS_PRINT_DEVICE`: 빠른 인쇄 고정 프린터 이름
- `WINDOWS_POS_PRINT_HTML_SETTLE_MS`: 위 `printHtmlSettleMs`와 동일(환경 변수가 우선). 기본 **260**
- `WINDOWS_POS_PRINT_SPOOL_FLUSH_MS`: 위 `postHtmlPrintSpoolFlushMs`와 동일(환경 변수가 우선). 기본 **350**
- `WINDOWS_POS_PRINT_HTML_QUEUE_GAP_MS`: 위 `printHtmlQueueGapMs`와 동일(환경 변수가 우선). 기본 **80**

PowerShell 예시:

```powershell
$env:WINDOWS_POS_URL = "https://your-domain.com/pos/login"
$env:WINDOWS_POS_KIOSK = "1"
```

## 실행

```bash
npm install
npm run dev
```

## 빌드

**권장:** `vercel-app/` 루트에서 아래 중 하나를 실행하면 `build-windows-pos.ps1`가 `runtime-config.json`·아이콘·브랜드(제품명)를 **한 번에** 맞춥니다.

- `npm run windows:pos:build` 또는 `npm run windows:pos:build:internal` — 내부(충만) 배포 URL·Choongman 브랜드
- `npm run windows:pos:build:external` — 판매(OmniFoodTech) URL·브랜드

`windows-pos/`에서만 `npm run build:win`을 쓰면, 커밋된 `runtime-config.json`과 제품명/아이콘 파이프라인이 서로 다른 경우가 있어 내부·외부가 어긋날 수 있습니다.

`package.json`의 `win.signAndEditExecutable`은 **false**(기본)로 두는 것을 권장합니다.  
`true`이면 electron-builder가 `winCodeSign` 번들을 풀 때 **macOS용 심볼릭 링크**를 만들려다, Windows에서 **개발자 모드**가 꺼져 있거나 **관리자 권한**이 없으면 `Cannot create symbolic link` 로 실패할 수 있습니다.

- **아이콘**: NSIS 설치/제거 프로그램·바로가기 등에는 `installerIcon` / `uninstallerIcon`(ICO)이 적용됩니다. 메인 `Choongman POS.exe`에 직접 ICO를 넣으려면 개발자 모드를 켠 뒤 `signAndEditExecutable`을 `true`로 바꿔 빌드하세요.

미서명 빌드 시(선택):

```powershell
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
npm run build:win
```

`vercel-app/scripts/build-windows-pos.ps1`는 인증서를 생략하면 위 설정을 자동으로 넣습니다.

`npm run build:win` 실행 시 `../scripts/generate-windows-pos-icon.ps1`가 자동 실행되어
`windows-pos/assets/icon.ico`를 생성/갱신합니다. 소스는 `../assets/brand/choongman-logo.png`이며,
바탕화면·작업 표시줄에서 깨지지 않도록 **다중 해상도 ICO**(`png-to-ico`)로 묶습니다.

## 업데이트/인쇄 단축키

- `Ctrl+Shift+U`: 업데이트 확인
- `Ctrl+P`: 인쇄창 열기 (기본 인쇄)
- `Ctrl+Shift+P`: 빠른 인쇄 (고정 프린터/옵션 사용)

## 매장별 프린터 설정 템플릿

`windows-pos/store-configs/`에 샘플 파일을 두고, 매장마다 프린터 이름/속도 프로필을 다르게 관리합니다.

- `store-a.sample.json`
- `store-b.sample.json`
- `store-c.sample.json`
- `store-speed-safe.sample.json` (안정 우선)
- `store-speed-fast.sample.json` (체감 속도 우선)
- `store-speed-turbo.sample.json` (고속, 모니터링 필수)
- `store-cm-silom-print-overlay.json` (CM Silom — 연속 주방 인쇄 본문 깨짐 대응, **기존 config에 병합**)

CM Silom 등 기존 `runtime-config.json`의 `print.*` 프린터 이름을 지우지 않고 타이밍만 올릴 때:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/merge-windows-pos-runtime-config.ps1 `
  -OverlayPath "store-configs/store-cm-silom-print-overlay.json" `
  -RuntimeConfigPath "$env:APPDATA\choongman-pos-windows\runtime-config.json"
```

적용 후 POS 앱을 재시작합니다.

권장 적용 순서:

1. `store-speed-safe.sample.json` 먼저 적용
2. 주문 20건 연속 출력(주방/홀)에서 누락·대화상자 폴백이 없으면 `store-speed-fast.sample.json` 적용
3. 추가로 더 줄여야 하면 `store-speed-turbo.sample.json` 적용
4. 실패가 보이면 `printHtmlSettleMs`만 한 단계 상향(예: 140 -> 180 -> 220)

주방/홀 분리 프린터를 쓸 때(완성형 템플릿):

- `print.receiptDeviceName`: 홀/결제 영수증
- `print.kitchen1DeviceName`~`kitchen3DeviceName`: 주방 1~3 스테이션
- `print.kitchenDeviceName`: 주방 공통 폴백
- `print.deviceName`: 레거시/전체 기본 폴백

설정한 프린터 이름이 이 PC에 없으면(프린터 기종 교체 등) 0.1.20부터 영수증·주방 모두 **Windows 기본 프린터**로 무인쇄한다(영수증은 백그라운드로 받아 둔 프린터 목록으로 확인 — 인쇄 대기 없음). 교체 후에는 `Printer check`에서 새 이름으로 다시 저장하는 것을 권장.

**현금 서랍 (0.1.22+)**: `receiptDeviceName`이 비어 있어도 Windows 기본 프린터로 ESC/POS 킥을 시도한다(영수증이 기본 프린터로 나가는 경우와 맞춤). 그래도 실패하면 `Printer check`에서 영수증 프린터명을 저장한다.

**래스터 인쇄 모드** `print.rasterEscPos: true` (0.1.21+, `Printer check` → 「이미지로 전송 (ESC/POS)」): 메모장은 되는데 POS 전표만 **백지**로 나오는 드라이버(예: AIMO QF300 + 범용 `POS-80 11.3.0.1`)용. 숨김 인쇄 창을 80mm × 8dots/mm(640)로 캡처 → 왼쪽 2mm부터 576 dots → `GS v 0` + 절단(`ESC J 24`, `GS V 66 0`)을 `scripts/send-thermal-escpos-raw-file.ps1`로 WinSpool RAW 전송. Android 앱 무음 인쇄와 같은 형식(`escpos-raster.js`). 켜면 드라이버 무인쇄·대화상자 폴백을 쓰지 않고, 절단도 같은 작업에 포함된다.

적용(프로젝트 루트 `vercel-app/`에서):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/use-windows-pos-store-config.ps1 -TemplatePath "store-configs/store-a.sample.json"
```

또는 절대경로로:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/use-windows-pos-store-config.ps1 -TemplatePath "C:\CM_ERP\vercel-app\windows-pos\store-configs\store-a.sample.json"
```

프린터 이름 확인은 Windows에서 아래 명령으로 가능합니다:

```powershell
Get-Printer | Select-Object Name, DriverName, PortName
```

## 운영 빌드 (아이콘/서명 포함)

프로젝트 루트(`vercel-app/`)에서:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-windows-pos.ps1 `
  -PosUrl "https://your-domain.com/pos/login" `
  -AllowedOrigin "https://your-domain.com" `
  -UpdateManifestUrl "https://your-domain.com/downloads/windows-pos/latest.json" `
  -Version "0.1.1" `
  -IconPath "C:\assets\cm-pos.ico" `
  -CertPfxPath "C:\cert\cm-pos-signing.pfx" `
  -CertPassword "your-password"
```

이후 배포 파일 게시 (**브랜드 필수** — 서로 덮어쓰지 않음):

```powershell
# 충만 내부 → cm-pos-windows-choongman-* + latest-choongman.json
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/publish-windows-pos.ps1 `
  -Brand choongman `
  -BaseUrl "https://choongman-erp.vercel.app" `
  -ReleaseNotes "파일럿 안정화 릴리스"

# Omni 판매 → cm-pos-windows-latest-* + latest.json
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/publish-windows-pos.ps1 `
  -Brand omnifoodtech `
  -BaseUrl "https://app.omnifoodtech.com" `
  -ReleaseNotes "Omni POS Windows release"
```

또는 `npm run windows:pos:publish:internal` / `npm run windows:pos:publish:external`
