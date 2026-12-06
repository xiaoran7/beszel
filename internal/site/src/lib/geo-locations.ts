import { SERVER_IP_MAP } from "@/lib/utils"
import type { NetworkMonitorRecord } from "@/types"

export type RegionGroup = "cn" | "us" | "ap" | "eu" | "other"

export interface GeoLocation {
	code: string
	city: string
	country: string
	lat: number
	lng: number
	regionGroup: RegionGroup
	/** True when inferred from low-latency probes rather than name/explicit config. */
	inferred?: boolean
}

export interface GeoPreset extends GeoLocation {
	id: string
	label: string
}

export const GEO_PRESETS: readonly GeoPreset[] = [
	{ id: "cn-changsha", label: "湖南长沙 · Changsha, CN", code: "CN", city: "Changsha", country: "China", lat: 28.23, lng: 112.94, regionGroup: "cn" },
	{ id: "cn-beijing", label: "北京 · Beijing, CN", code: "CN", city: "Beijing", country: "China", lat: 39.9, lng: 116.4, regionGroup: "cn" },
	{ id: "cn-hangzhou", label: "杭州 · Hangzhou, CN", code: "CN", city: "Hangzhou", country: "China", lat: 30.27, lng: 120.15, regionGroup: "cn" },
	{ id: "cn-shanghai", label: "上海 · Shanghai, CN", code: "CN", city: "Shanghai", country: "China", lat: 31.23, lng: 121.47, regionGroup: "cn" },
	{ id: "cn-shenzhen", label: "深圳 · Shenzhen, CN", code: "CN", city: "Shenzhen", country: "China", lat: 22.54, lng: 114.06, regionGroup: "cn" },
	{ id: "cn-guangzhou", label: "广州 · Guangzhou, CN", code: "CN", city: "Guangzhou", country: "China", lat: 23.13, lng: 113.26, regionGroup: "cn" },
	{ id: "cn-chengdu", label: "成都 · Chengdu, CN", code: "CN", city: "Chengdu", country: "China", lat: 30.57, lng: 104.07, regionGroup: "cn" },
	{ id: "hk-hk", label: "香港 · Hong Kong", code: "HK", city: "Hong Kong", country: "Hong Kong", lat: 22.32, lng: 114.17, regionGroup: "ap" },
	{ id: "tw-taipei", label: "台北 · Taipei, TW", code: "TW", city: "Taipei", country: "Taiwan", lat: 25.03, lng: 121.56, regionGroup: "ap" },
	{ id: "jp-tokyo", label: "东京 · Tokyo, JP", code: "JP", city: "Tokyo", country: "Japan", lat: 35.68, lng: 139.65, regionGroup: "ap" },
	{ id: "jp-osaka", label: "大阪 · Osaka, JP", code: "JP", city: "Osaka", country: "Japan", lat: 34.69, lng: 135.5, regionGroup: "ap" },
	{ id: "sg-sg", label: "新加坡 · Singapore", code: "SG", city: "Singapore", country: "Singapore", lat: 1.35, lng: 103.82, regionGroup: "ap" },
	{ id: "kr-seoul", label: "首尔 · Seoul, KR", code: "KR", city: "Seoul", country: "South Korea", lat: 37.57, lng: 126.98, regionGroup: "ap" },
	{ id: "us-la", label: "洛杉矶 / 美西 · Los Angeles, US", code: "US", city: "Los Angeles", country: "United States", lat: 34.05, lng: -118.24, regionGroup: "us" },
	{ id: "us-sj", label: "圣何塞 · San Jose, US", code: "US", city: "San Jose", country: "United States", lat: 37.34, lng: -121.89, regionGroup: "us" },
	{ id: "us-seattle", label: "西雅图 · Seattle, US", code: "US", city: "Seattle", country: "United States", lat: 47.61, lng: -122.33, regionGroup: "us" },
	{ id: "us-ny", label: "纽约 / 美东 · New York, US", code: "US", city: "New York", country: "United States", lat: 40.71, lng: -74.01, regionGroup: "us" },
	{ id: "us-dallas", label: "达拉斯 · Dallas, US", code: "US", city: "Dallas", country: "United States", lat: 32.78, lng: -96.8, regionGroup: "us" },
	{ id: "us-chicago", label: "芝加哥 · Chicago, US", code: "US", city: "Chicago", country: "United States", lat: 41.88, lng: -87.63, regionGroup: "us" },
	{ id: "ca-montreal", label: "蒙特利尔 · Montreal, CA", code: "CA", city: "Montreal", country: "Canada", lat: 45.5, lng: -73.57, regionGroup: "us" },
	{ id: "ca-toronto", label: "多伦多 · Toronto, CA", code: "CA", city: "Toronto", country: "Canada", lat: 43.65, lng: -79.38, regionGroup: "us" },
	{ id: "de-frankfurt", label: "法兰克福 · Frankfurt, DE", code: "DE", city: "Frankfurt", country: "Germany", lat: 50.11, lng: 8.68, regionGroup: "eu" },
	{ id: "uk-london", label: "伦敦 · London, UK", code: "UK", city: "London", country: "United Kingdom", lat: 51.51, lng: -0.13, regionGroup: "eu" },
	{ id: "nl-amsterdam", label: "阿姆斯特丹 · Amsterdam, NL", code: "NL", city: "Amsterdam", country: "Netherlands", lat: 52.37, lng: 4.9, regionGroup: "eu" },
	{ id: "fr-paris", label: "巴黎 · Paris, FR", code: "FR", city: "Paris", country: "France", lat: 48.86, lng: 2.35, regionGroup: "eu" },
	{ id: "au-sydney", label: "悉尼 · Sydney, AU", code: "AU", city: "Sydney", country: "Australia", lat: -33.87, lng: 151.21, regionGroup: "ap" },
]

const PRESET_BY_ID = new Map(GEO_PRESETS.map((p) => [p.id, p]))

/** Match rules ordered from most specific city/region to broad country fallback. */
const GEO_RULES: { presetId: string; tokens?: string[]; zh?: string[] }[] = [
	{ presetId: "cn-changsha", tokens: ["changsha", "hunan"], zh: ["长沙", "湖南"] },
	{ presetId: "cn-beijing", tokens: ["beijing", "bj", "huawei"], zh: ["北京", "华为云"] },
	{ presetId: "cn-hangzhou", tokens: ["hangzhou", "hz", "aliyun"], zh: ["杭州", "阿里云"] },
	{ presetId: "cn-shanghai", tokens: ["shanghai", "sha"], zh: ["上海"] },
	{ presetId: "cn-shenzhen", tokens: ["shenzhen", "sz"], zh: ["深圳"] },
	{ presetId: "cn-guangzhou", tokens: ["guangzhou", "gz"], zh: ["广州"] },
	{ presetId: "cn-chengdu", tokens: ["chengdu", "cd"], zh: ["成都"] },
	{ presetId: "hk-hk", tokens: ["hongkong", "hk", "hkg"], zh: ["香港"] },
	{ presetId: "tw-taipei", tokens: ["taipei", "taiwan", "tw"], zh: ["台北", "台湾"] },
	{ presetId: "jp-tokyo", tokens: ["tokyo", "jp", "japan", "nrt", "tyo"], zh: ["东京", "日本"] },
	{ presetId: "jp-osaka", tokens: ["osaka", "kix"], zh: ["大阪"] },
	{ presetId: "sg-sg", tokens: ["singapore", "sg", "sin"], zh: ["新加坡"] },
	{ presetId: "kr-seoul", tokens: ["seoul", "kr", "korea", "icn"], zh: ["首尔", "韩国"] },
	{ presetId: "us-sj", tokens: ["sanjose", "sjc"], zh: ["圣何塞"] },
	{ presetId: "us-seattle", tokens: ["seattle", "sea"], zh: ["西雅图"] },
	{ presetId: "us-dallas", tokens: ["dallas", "dfw"], zh: ["达拉斯"] },
	{ presetId: "us-chicago", tokens: ["chicago", "ord"], zh: ["芝加哥"] },
	{ presetId: "us-ny", tokens: ["newyork", "nyc", "ewr", "useast"], zh: ["纽约", "美东"] },
	{ presetId: "us-la", tokens: ["losangeles", "lax", "uswest", "california"], zh: ["洛杉矶", "美西", "加州"] },
	{ presetId: "ca-montreal", tokens: ["montreal", "yul"], zh: ["蒙特利尔", "加拿大"] },
	{ presetId: "ca-toronto", tokens: ["toronto", "yyz", "ca", "canada"], zh: ["多伦多"] },
	{ presetId: "de-frankfurt", tokens: ["frankfurt", "fra", "germany", "de"], zh: ["法兰克福", "德国"] },
	{ presetId: "uk-london", tokens: ["london", "lhr", "uk", "britain"], zh: ["伦敦", "英国"] },
	{ presetId: "nl-amsterdam", tokens: ["amsterdam", "ams", "nl"], zh: ["阿姆斯特丹", "荷兰"] },
	{ presetId: "fr-paris", tokens: ["paris", "cdg", "fr", "france"], zh: ["巴黎", "法国"] },
	{ presetId: "au-sydney", tokens: ["sydney", "syd", "au", "australia"], zh: ["悉尼", "澳大利亚"] },
	// Broad country fallbacks last
	{ presetId: "us-la", tokens: ["us", "usa", "america"], zh: ["美国"] },
	{ presetId: "cn-beijing", tokens: ["cn", "china", "tencent"], zh: ["中国", "国内"] },
]

const CITY_NAME_TO_PRESET: Record<string, string> = {
	tokyo: "jp-tokyo",
	"tokyo old": "jp-tokyo",
	"los angeles": "us-la",
	"new york": "us-ny",
	montreal: "ca-montreal",
	beijing: "cn-beijing",
	hangzhou: "cn-hangzhou",
	shanghai: "cn-shanghai",
	changsha: "cn-changsha",
	singapore: "sg-sg",
	frankfurt: "de-frankfurt",
	london: "uk-london",
	seoul: "kr-seoul",
	"hong kong": "hk-hk",
}

const STORAGE_KEY = "beszel-node-geo-overrides-v1"

export function loadGeoOverrides(): Record<string, string> {
	try {
		const raw = localStorage.getItem(STORAGE_KEY)
		if (!raw) return {}
		const parsed = JSON.parse(raw)
		return parsed && typeof parsed === "object" ? parsed : {}
	} catch {
		return {}
	}
}

export function saveGeoOverride(systemId: string, presetId: string | null): Record<string, string> {
	const next = { ...loadGeoOverrides() }
	if (presetId && PRESET_BY_ID.has(presetId)) {
		next[systemId] = presetId
	} else {
		delete next[systemId]
	}
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
	} catch {}
	return next
}

function tokenizeAlphaNum(source: string): Set<string> {
	const set = new Set<string>()
	for (const part of source.toLowerCase().split(/[^a-z0-9]+/)) {
		if (part) set.add(part)
	}
	return set
}

function matchPresetFromText(source: string): GeoPreset | undefined {
	const tokens = tokenizeAlphaNum(source)
	for (const rule of GEO_RULES) {
		if (rule.zh?.some((kw) => source.includes(kw))) {
			return PRESET_BY_ID.get(rule.presetId)
		}
		if (rule.tokens?.some((kw) => tokens.has(kw))) {
			return PRESET_BY_ID.get(rule.presetId)
		}
	}
	return undefined
}

/**
 * Resolve a server's geographic location & coordinates for both badges and the 3D globe.
 * Priority:
 * 1) User manual override (saved in localStorage)
 * 2) Existing SERVER_IP_MAP inventory lookup
 * 3) Name/host English & Chinese city/region keywords
 * 4) Low-latency (<20ms) proximity inference from the node's own network probes (e.g. local router)
 */
export function resolveServerGeo(
	system: { id: string; host?: string; name?: string },
	monitors?: NetworkMonitorRecord[],
	overrides?: Record<string, string>
): GeoLocation {
	const overrideId = overrides?.[system.id]
	if (overrideId) {
		const preset = PRESET_BY_ID.get(overrideId)
		if (preset) return preset
	}

	const cleanHost = system.host ? system.host.split(":")[0].trim() : ""
	const mapped = SERVER_IP_MAP[cleanHost]
	if (mapped) {
		const cityKey = mapped.location.split(",")[0].trim().toLowerCase()
		const preset = CITY_NAME_TO_PRESET[cityKey] ? PRESET_BY_ID.get(CITY_NAME_TO_PRESET[cityKey]) : undefined
		if (preset) return preset
	}

	const source = `${system.name ?? ""} ${cleanHost}`
	const textMatch = matchPresetFromText(source)
	if (textMatch) return textMatch

	// Proximity inference: if a local node/router pings a named domestic probe under 20ms, infer its province
	if (monitors && monitors.length > 0) {
		let bestMs = Infinity
		let bestPreset: GeoPreset | undefined
		for (const m of monitors) {
			if (!m.enabled || m.res <= 0 || m.loss1h >= 80) continue
			const ms = m.res / 1000
			if (ms <= 20 && ms < bestMs && m.name) {
				const probePreset = matchPresetFromText(m.name)
				if (probePreset) {
					bestMs = ms
					bestPreset = probePreset
				}
			}
		}
		if (bestPreset) {
			return { ...bestPreset, inferred: true }
		}
	}

	return {
		code: "NODE",
		city: "Global",
		country: "Unknown",
		lat: 30,
		lng: 114,
		regionGroup: "other",
		inferred: true,
	}
}

/** Infer the geographic anchor point of the fleet's shared 三网 probes (used as flight-arc target on the globe). */
export function inferTriNetAnchorGeo(monitors: NetworkMonitorRecord[]): GeoLocation {
	const counts = new Map<string, number>()
	for (const m of monitors) {
		if (!m.enabled || !m.name) continue
		const preset = matchPresetFromText(m.name)
		if (preset && preset.regionGroup === "cn") {
			counts.set(preset.id, (counts.get(preset.id) ?? 0) + 1)
		}
	}
	let winnerId: string | undefined
	let winnerCount = 0
	for (const [id, count] of counts) {
		if (count > winnerCount) {
			winnerId = id
			winnerCount = count
		}
	}
	return (
		(winnerId ? PRESET_BY_ID.get(winnerId) : undefined) ?? {
			code: "CN",
			city: "China",
			country: "China",
			lat: 30.5,
			lng: 114.3,
			regionGroup: "cn",
		}
	)
}

export const REGION_GROUP_LABELS: Record<RegionGroup | "all", string> = {
	all: "全部节点",
	cn: "国内 CN",
	us: "北美 US/CA",
	ap: "亚太 AP",
	eu: "欧洲 EU",
	other: "其他",
}
