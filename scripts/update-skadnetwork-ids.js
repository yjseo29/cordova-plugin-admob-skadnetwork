#!/usr/bin/env node

//
// SKAdNetworkItems 자동 갱신 hook (after_prepare, iOS 전용)
//
// 애드몹이 권장하는 SKAdNetwork ID 목록은 주기적으로 갱신됨:
//   https://developers.google.com/admob/ios/privacy/strategies#skadnetwork
// 이 hook이 페이지에서 ID를 추출해 앱 타겟 Info.plist의 SKAdNetworkItems에 반영함.
//
// - 병합 규칙: "가져온 목록 ∪ Info.plist 기존 목록" 합집합 (알파벳 정렬, 중복 제거).
//   → admob 외 플러그인(페이스북 미디에이션 등)이 넣은 ID를 지우지 않음.
// - 캐시: OS 임시 디렉토리(머신 공용 — 같은 머신의 다른 앱 빌드와 공유), TTL = CACHE_TTL_DAYS.
//   신선하면 네트워크 안 탐. 네트워크/파싱 실패 시 만료된 캐시라도 사용(경고),
//   캐시도 없으면 plist를 건드리지 않고 경고만 (기존 정적 목록 유지 — 빌드는 항상 안전).
// - 파싱 안전장치: ID 형식 검증 + 최소 개수 + 구글 자체 ID(cstr6suwn9) 포함 여부 확인.
//   페이지 구조가 바뀌어 추출이 이상해지면 실패로 처리하고 캐시로 폴백.
//

const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');

const SOURCE_URL = 'https://developers.google.com/admob/ios/privacy/strategies';
const CACHE_TTL_DAYS = 3;          // 이 기간 안에는 네트워크를 타지 않음
const FETCH_TIMEOUT_MS = 15000;
const MIN_EXPECTED_IDS = 30;       // 이보다 적게 추출되면 파싱 실패로 간주
const GOOGLE_OWN_ID = 'cstr6suwn9.skadnetwork'; // 구글 자체 ID — 목록에 반드시 있어야 정상

const CACHE_FILE = path.join(os.tmpdir(), 'cordova-plugin-admob-skadnetwork-cache.json');
const TAG = '[admob-skadnetwork]';

// ── 페이지 fetch (리다이렉트 추적 + 타임아웃) ────────────────────────────────

function fetchUrl(url, redirectsLeft) {
    return new Promise((resolve, reject) => {
        const req = https.get(url, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
                res.resume();
                resolve(fetchUrl(new URL(res.headers.location, url).href, redirectsLeft - 1));
                return;
            }
            if (res.statusCode !== 200) {
                res.resume();
                reject(new Error('HTTP ' + res.statusCode));
                return;
            }
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => (body += chunk));
            res.on('end', () => resolve(body));
        });
        req.setTimeout(FETCH_TIMEOUT_MS, () => req.destroy(new Error('timeout')));
        req.on('error', reject);
    });
}

// HTML에서 SKAdNetwork ID 추출 + 검증. 이상하면 null (호출부가 캐시로 폴백)
function parseIds(html) {
    const ids = [...new Set(html.match(/[a-z0-9]+\.skadnetwork/g) || [])].sort();
    if (ids.length < MIN_EXPECTED_IDS || !ids.includes(GOOGLE_OWN_ID)) return null;
    return ids;
}

// ── 캐시 ─────────────────────────────────────────────────────────────────────

function readCache() {
    try {
        const data = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
        if (!Array.isArray(data.ids) || data.ids.length === 0) return null;
        const ageDays = (Date.now() - (data.fetchedAt || 0)) / 86400000;
        return { ids: data.ids, ageDays, fresh: ageDays < CACHE_TTL_DAYS };
    } catch (e) {
        return null;
    }
}

// ── Info.plist 패치 ──────────────────────────────────────────────────────────

// <key>SKAdNetworkItems</key> 뒤의 균형 잡힌 <array>...</array> 블록 위치
function findItemsArray(text) {
    const keyTag = '<key>SKAdNetworkItems</key>';
    const keyIdx = text.indexOf(keyTag);
    if (keyIdx === -1) return null;
    const open = text.indexOf('<array', keyIdx + keyTag.length);
    if (open === -1) return null;
    let depth = 0;
    const re = /<array\/>|<array>|<\/array>/g;
    re.lastIndex = open;
    let m;
    while ((m = re.exec(text)) !== null) {
        if (m[0] === '<array>') depth++;
        else if (m[0] === '<array/>') { if (depth === 0) return [keyIdx, m.index + m[0].length]; }
        else {
            depth--;
            if (depth === 0) return [keyIdx, m.index + m[0].length];
        }
    }
    return null;
}

function buildItemsXml(ids) {
    const lines = ['<key>SKAdNetworkItems</key>', '\t<array>'];
    for (const id of ids) {
        lines.push('\t\t<dict>');
        lines.push('\t\t\t<key>SKAdNetworkIdentifier</key>');
        lines.push('\t\t\t<string>' + id + '</string>');
        lines.push('\t\t</dict>');
    }
    lines.push('\t</array>');
    return lines.join('\n');
}

function patchPlist(plistPath, fetchedIds) {
    const before = fs.readFileSync(plistPath, 'utf8');
    const range = findItemsArray(before);

    // 기존 plist의 ID들과 합집합 (다른 플러그인이 넣은 미디에이션 ID 보존)
    const existing = range
        ? (before.slice(range[0], range[1]).match(/[a-z0-9]+\.skadnetwork/g) || [])
        : [];
    const merged = [...new Set([...fetchedIds, ...existing])].sort();
    const itemsXml = buildItemsXml(merged);

    let after;
    if (range) {
        after = before.slice(0, range[0]) + itemsXml + before.slice(range[1]);
    } else {
        const closing = before.lastIndexOf('</dict>');
        if (closing === -1) throw new Error('root <dict> not found: ' + plistPath);
        after = before.slice(0, closing) + '\t' + itemsXml + '\n' + before.slice(closing);
    }

    const changed = after !== before;
    if (changed) fs.writeFileSync(plistPath, after);
    return {
        changed,
        total: merged.length,
        // 구글 목록에는 없지만 기존 plist에 있어서 보존한 ID 수 (미디에이션 등)
        kept: existing.filter((id) => !fetchedIds.includes(id)).length,
    };
}

// ── hook 엔트리 ──────────────────────────────────────────────────────────────

module.exports = async function (ctx) {
    const projectRoot = ctx.opts.projectRoot;
    const iosRoot = path.join(projectRoot, 'platforms', 'ios');
    if (!fs.existsSync(iosRoot)) return;

    const cache = readCache();

    // 1) ID 목록 확보: 신선한 캐시 → 그대로 / 아니면 fetch → 실패 시 만료 캐시 폴백
    let ids = null;
    let source;
    if (cache && cache.fresh) {
        ids = cache.ids;
        source = `cache (${cache.ageDays.toFixed(1)}d old)`;
    } else {
        try {
            const html = await fetchUrl(SOURCE_URL, 3);
            ids = parseIds(html);
            if (!ids) throw new Error(`parse failed (extracted ids look wrong — page layout may have changed: ${SOURCE_URL})`);
            fs.writeFileSync(CACHE_FILE, JSON.stringify({ fetchedAt: Date.now(), ids }, null, 2));
            source = 'network';
        } catch (e) {
            if (cache) {
                ids = cache.ids;
                source = `STALE cache (${cache.ageDays.toFixed(1)}d old)`;
                console.warn(`${TAG} ⚠️  fetch failed (${e.message}) — falling back to stale cache`);
            } else {
                console.warn(`${TAG} ⚠️  fetch failed (${e.message}) and no cache — leaving existing SKAdNetworkItems untouched`);
                return;
            }
        }
    }

    // 2) 앱 타겟 Info.plist 패치 (<앱이름>/<앱이름>-Info.plist 자동 탐색)
    for (const entry of fs.readdirSync(iosRoot, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name === 'Pods' || entry.name === 'CordovaLib') continue;
        const plistPath = path.join(iosRoot, entry.name, entry.name + '-Info.plist');
        if (!fs.existsSync(plistPath)) continue;
        const result = patchPlist(plistPath, ids);
        console.log(
            `${TAG} ${result.changed ? 'updated' : 'already up-to-date'}: ` +
            `${result.total} ids (google ${ids.length} + kept ${result.kept}, source=${source}) — ${plistPath}`
        );
    }
};

// 테스트/검증용 내보내기
module.exports.parseIds = parseIds;
module.exports.patchPlist = patchPlist;
