# cordova-plugin-admob-skadnetwork

copyright ⓒ yjteam

A Cordova plugin that **keeps `SKAdNetworkItems` in your iOS `Info.plist` up to date**
with Google AdMob's recommended SKAdNetwork ID list. No native code, no JS module —
just a single `after_prepare` hook.

AdMob updates its SKAdNetwork ID list periodically
([official docs](https://developers.google.com/admob/ios/privacy/strategies#skadnetwork)),
and keeping it in sync by hand is easy to forget. On every `cordova prepare` (and build), this plugin:

1. Extracts the SKAdNetwork IDs from the docs page (with format validation, a minimum-count
   check, and a sanity check that Google's own ID is present)
2. **Caches the list for 3 days** (OS temp directory, shared across apps on the same machine) —
   no network request while the cache is fresh
3. **Merges (union)** the fetched list with the existing entries in Info.plist — IDs added by
   other plugins (e.g. Facebook mediation) are preserved
4. Falls back safely on failure: stale cache → if none, leaves the plist untouched
   (your build always succeeds)

## Installation

```
$ cordova plugin add https://github.com/yjseo29/cordova-plugin-admob-skadnetwork
```

That's it — no configuration.

## Build log example

```
[admob-skadnetwork] updated: 57 ids (google 50 + kept 7, source=network) — .../MyApp-Info.plist
[admob-skadnetwork] already up-to-date: 57 ids (google 50 + kept 7, source=cache (0.2d old)) — ...
```

- `google N` = IDs fetched from the docs, `kept M` = IDs not in Google's list but preserved
  from the existing plist
- If you keep seeing `⚠️ fetch failed ...` warnings, the source page layout may have changed —
  check the constants in `scripts/update-skadnetwork-ids.js`

## Requirements

- Only runs when the iOS platform is present (`platforms/ios`); does nothing otherwise
- The app target plist is auto-detected as `platforms/ios/<AppName>/<AppName>-Info.plist`
  (standard cordova-ios layout)

---

# 한국어

iOS `Info.plist`의 **`SKAdNetworkItems`를 애드몹 권장 목록으로 자동 갱신**하는 Cordova 플러그인.
네이티브 코드/JS 모듈 없이 `after_prepare` hook 하나로 동작한다.

애드몹의 SKAdNetwork ID 목록은 주기적으로 갱신되는데
([공식 문서](https://developers.google.com/admob/ios/privacy/strategies?hl=ko#skadnetwork)),
수동 복사/붙여넣기는 잊어버리기 쉽다. 이 플러그인은 매 `cordova prepare`(빌드 포함) 시:

1. 문서 페이지에서 SKAdNetwork ID를 추출 (형식 검증 + 최소 개수 + 구글 자체 ID 포함 확인)
2. **3일 캐시** (OS 임시 디렉토리, 같은 머신의 앱들과 공유) — 신선하면 네트워크를 타지 않음
3. Info.plist의 기존 목록과 **합집합** — 페이스북 미디에이션 등 다른 플러그인이 넣은 ID 보존
4. 실패 시 폴백: 만료된 캐시 → 그것도 없으면 기존 값 유지 (빌드는 항상 성공)

## 설치

```
$ cordova plugin add https://github.com/yjseo29/cordova-plugin-admob-skadnetwork
```

설치만 하면 끝. 설정 없음.

## 빌드 로그 예시

```
[admob-skadnetwork] updated: 57 ids (google 50 + kept 7, source=network) — .../DAILY DAY-Info.plist
[admob-skadnetwork] already up-to-date: 57 ids (google 50 + kept 7, source=cache (0.2d old)) — ...
```

- `google N` = 문서에서 가져온 개수, `kept M` = 구글 목록엔 없지만 기존 plist에 있어 보존한 개수
- `⚠️ fetch failed ...` 경고가 계속 보이면 `SOURCE_URL` 페이지가 개편됐을 수 있음 —
  `scripts/update-skadnetwork-ids.js`의 상수 확인

## 동작 조건

- iOS 플랫폼이 추가된 프로젝트에서만 동작 (`platforms/ios` 없으면 아무것도 안 함)
- 앱 타겟 plist는 `platforms/ios/<앱이름>/<앱이름>-Info.plist` 패턴으로 자동 탐색 (cordova-ios 표준)
