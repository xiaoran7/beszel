import type { MonitorStats, NetworkMonitorRecord } from "@/types"
import { getMonitorLabel } from "@/lib/network-monitor-utils"
import { type QualityLevel, latencyQualityFor, lossQuality } from "@/lib/probe-quality"

export type CarrierId = "telecom" | "unicom" | "mobile" | "other"
export type TriNetCarrierId = "telecom" | "unicom" | "mobile"

export interface CarrierMeta {
	id: CarrierId
	label: string
	shortLabel: string
	enLabel: string
	color: string
	darkColor: string
	badgeClass: string
	dotClass: string
}

export const TRI_NET_ORDER: readonly TriNetCarrierId[] = ["telecom", "unicom", "mobile"]

export const CARRIER_META: Record<CarrierId, CarrierMeta> = {
	telecom: {
		id: "telecom",
		label: "电信",
		shortLabel: "CT",
		enLabel: "Telecom",
		color: "#0284c7",
		darkColor: "#38bdf8",
		badgeClass: "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25",
		dotClass: "bg-sky-500 dark:bg-sky-400",
	},
	unicom: {
		id: "unicom",
		label: "联通",
		shortLabel: "CU",
		enLabel: "Unicom",
		color: "#d97706",
		darkColor: "#fbbf24",
		badgeClass: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25",
		dotClass: "bg-amber-500 dark:bg-amber-400",
	},
	mobile: {
		id: "mobile",
		label: "移动",
		shortLabel: "CM",
		enLabel: "Mobile",
		color: "#059669",
		darkColor: "#34d399",
		badgeClass: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
		dotClass: "bg-emerald-500 dark:bg-emerald-400",
	},
	other: {
		id: "other",
		label: "其他",
		shortLabel: "NET",
		enLabel: "Probe",
		color: "#7c3aed",
		darkColor: "#a78bfa",
		badgeClass: "bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/25",
		dotClass: "bg-violet-500 dark:bg-violet-400",
	},
}

export interface MonitorSeriesPoint {
	ts: number
	avgMs: number
	minMs: number
	maxMs: number
	lossPct: number
	total: number
	success: number
}

export interface TriNetProbeSlot {
	carrier: TriNetCarrierId
	monitor: NetworkMonitorRecord
}

export interface PartitionedMonitors {
	primaryTriNet: TriNetProbeSlot[]
	secondaryProbes: NetworkMonitorRecord[]
}

export interface MonitorComputedMetrics {
	currentMs: number | null
	avgMs: number | null
	minMs: number | null
	maxMs: number | null
	jitterMs: number | null
	lossPct: number
	latencyLevel: QualityLevel
	lossLevel: QualityLevel
	overallLevel: QualityLevel
}

const TELECOM_PAT = /电信|telecom|cn2|ct163|\bct\b/i
const UNICOM_PAT = /联通|unicom|9929|4837|\bcu\b/i
const MOBILE_PAT = /移动|mobile|cmcc|cmin2|\bcm\b/i
const DNS_PAT = /\bdns\b/i

/** Identify China's three major carriers (Telecom / Unicom / Mobile) from monitor name or known target prefixes. */
export function classifyCarrier(monitor: Pick<NetworkMonitorRecord, "name" | "target">): CarrierId {
	const name = (monitor.name ?? "").trim()
	const target = (monitor.target ?? "").trim()
	const text = `${name} ${target}`

	if (TELECOM_PAT.test(text) || /^(202\.97\.)/.test(target)) {
		return "telecom"
	}
	if (UNICOM_PAT.test(text) || /^(219\.158\.)/.test(target)) {
		return "unicom"
	}
	if (MOBILE_PAT.test(text) || /^(221\.176\.)/.test(target)) {
		return "mobile"
	}
	return "other"
}

/** Rank candidate probes for the same carrier: prefer non-DNS ICMP probes shared across nodes. */
function carrierProbePriority(monitor: NetworkMonitorRecord, sharedCount: number): number {
	const name = (monitor.name ?? "").trim()
	let score = sharedCount * 100
	if (monitor.protocol === "icmp") score += 30
	if (!DNS_PAT.test(name)) score += 40
	if (monitor.loss1h < 100) score += 20
	if (monitor.res > 0) score += 10
	return score
}

/**
 * Split a system's monitors into:
 * 1) Primary Three-Network (电信 / 联通 / 移动) slots (at most one primary probe per carrier)
 * 2) Secondary probes (DNS checks, extra regional monitors, custom endpoints)
 */
export function partitionSystemMonitors(
	monitors: NetworkMonitorRecord[] | undefined,
	sharedCounts?: Map<string, number>
): PartitionedMonitors {
	if (!monitors || monitors.length === 0) {
		return { primaryTriNet: [], secondaryProbes: [] }
	}

	const bestByCarrier = new Map<TriNetCarrierId, NetworkMonitorRecord>()
	const bestScore = new Map<TriNetCarrierId, number>()
	const candidates = monitors.filter((m) => m.enabled)

	for (const monitor of candidates) {
		const carrier = classifyCarrier(monitor)
		if (carrier === "other") continue
		const score = carrierProbePriority(monitor, sharedCounts?.get(monitor.target) ?? 1)
		const prev = bestScore.get(carrier) ?? -Infinity
		if (score > prev) {
			bestScore.set(carrier, score)
			bestByCarrier.set(carrier, monitor)
		}
	}

	const pickedIds = new Set<string>()
	const primaryTriNet: TriNetProbeSlot[] = []
	for (const carrier of TRI_NET_ORDER) {
		const monitor = bestByCarrier.get(carrier)
		if (monitor) {
			pickedIds.add(monitor.id)
			primaryTriNet.push({ carrier, monitor })
		}
	}

	const secondaryProbes = candidates
		.filter((m) => !pickedIds.has(m.id))
		.sort((a, b) => {
			// Active probes before dead 100% loss probes
			const deadDiff = Number(a.loss1h >= 99.9 && a.res === 0) - Number(b.loss1h >= 99.9 && b.res === 0)
			if (deadDiff !== 0) return deadDiff
			const sharedDiff = (sharedCounts?.get(b.target) ?? 0) - (sharedCounts?.get(a.target) ?? 0)
			if (sharedDiff !== 0) return sharedDiff
			return getMonitorLabel(a).localeCompare(getMonitorLabel(b))
		})

	return { primaryTriNet, secondaryProbes }
}

/** Format milliseconds cleanly for 三网 latency displays. */
export function formatLatencyMs(ms: number | null | undefined): string {
	if (ms == null || !Number.isFinite(ms) || ms <= 0) return "—"
	if (ms < 1) return `${ms.toFixed(2)}ms`
	if (ms < 100) return `${ms.toFixed(1)}ms`
	return `${Math.round(ms)}ms`
}

/** Combine latency and packet loss levels into a single route health tier. */
export function worstQualityLevel(a: QualityLevel, b: QualityLevel): QualityLevel {
	const rank: Record<QualityLevel, number> = { idle: 0, good: 1, warn: 2, bad: 3 }
	return rank[a] >= rank[b] ? a : b
}

/**
 * Derive current latency, window avg/min/max, RFC-style jitter, and weighted packet loss
 * from historical `network_monitor_stats` points plus optional live `rt_metrics` reading.
 */
export function computeMonitorMetrics(
	monitor: NetworkMonitorRecord,
	points: MonitorSeriesPoint[] | undefined,
	live?: MonitorStats
): MonitorComputedMetrics {
	const liveUs = live?.res_avg && live.res_avg > 0 ? live.res_avg : undefined
	const fallbackUs = monitor.res > 0 ? monitor.res : undefined
	const latestPointMs = points?.length ? [...points].reverse().find((p) => p.avgMs > 0)?.avgMs : undefined

	const currentMs =
		liveUs !== undefined ? liveUs / 1000 : fallbackUs !== undefined ? fallbackUs / 1000 : (latestPointMs ?? null)

	let avgMs: number | null = monitor.resAvg1h > 0 ? monitor.resAvg1h / 1000 : null
	let minMs: number | null = monitor.resMin1h > 0 ? monitor.resMin1h / 1000 : null
	let maxMs: number | null = monitor.resMax1h > 0 ? monitor.resMax1h / 1000 : null
	let jitterMs: number | null = null
	let lossPct = live ? Math.round(live.loss * 10) / 10 : Math.round((monitor.loss1h || 0) * 10) / 10

	if (points && points.length > 0) {
		let weightedSum = 0
		let successTotal = 0
		let probeTotal = 0
		let minVal = Infinity
		let maxVal = -Infinity
		let jitterSum = 0
		let jitterPairs = 0
		let prevMs: number | null = null

		for (const pt of points) {
			probeTotal += pt.total
			successTotal += pt.success
			if (pt.avgMs > 0 && pt.success > 0) {
				weightedSum += pt.avgMs * pt.success
				if (pt.minMs > 0 && pt.minMs < minVal) minVal = pt.minMs
				if (pt.maxMs > maxVal) maxVal = pt.maxMs
				if (prevMs !== null) {
					jitterSum += Math.abs(pt.avgMs - prevMs)
					jitterPairs += 1
				}
				prevMs = pt.avgMs
			}
		}

		if (successTotal > 0) {
			avgMs = weightedSum / successTotal
			minMs = Number.isFinite(minVal) ? minVal : avgMs
			maxMs = Number.isFinite(maxVal) ? maxVal : avgMs
		}
		if (jitterPairs > 0) {
			jitterMs = jitterSum / jitterPairs
		}
		if (probeTotal > 0) {
			lossPct = Math.round(((probeTotal - successTotal) / probeTotal) * 1000) / 10
		}
	}

	const referenceUs = currentMs !== null ? currentMs * 1000 : avgMs !== null ? avgMs * 1000 : undefined
	const latencyLevel = latencyQualityFor(monitor.protocol, referenceUs)
	const lossLevel = lossQuality(lossPct)
	const overallLevel = worstQualityLevel(latencyLevel, lossLevel)

	return {
		currentMs,
		avgMs,
		minMs,
		maxMs,
		jitterMs,
		lossPct,
		latencyLevel,
		lossLevel,
		overallLevel,
	}
}

export interface FleetCarrierSummary {
	carrier: TriNetCarrierId
	avgMs: number | null
	bestMs: number | null
	bestSystemId: string | null
	lossPct: number | null
	nodeCount: number
	level: QualityLevel
}

/** Aggregate fleet-wide average latency and loss per 三网 carrier for the top KPI header. */
export function computeFleetTriNetSummary(
	monitors: NetworkMonitorRecord[],
	onlineSystemIds: Set<string>,
	liveBySystem?: Record<string, Record<string, MonitorStats> | undefined>
): Record<TriNetCarrierId, FleetCarrierSummary> {
	const sharedCounts = new Map<string, number>()
	const bySystem = new Map<string, NetworkMonitorRecord[]>()
	for (const m of monitors) {
		if (!m.enabled || !onlineSystemIds.has(m.system)) continue
		sharedCounts.set(m.target, (sharedCounts.get(m.target) ?? 0) + 1)
		const list = bySystem.get(m.system)
		if (list) list.push(m)
		else bySystem.set(m.system, [m])
	}

	const acc: Record<
		TriNetCarrierId,
		{ sumMs: number; countMs: number; sumLoss: number; countNodes: number; bestMs: number; bestSystemId: string | null }
	> = {
		telecom: { sumMs: 0, countMs: 0, sumLoss: 0, countNodes: 0, bestMs: Infinity, bestSystemId: null },
		unicom: { sumMs: 0, countMs: 0, sumLoss: 0, countNodes: 0, bestMs: Infinity, bestSystemId: null },
		mobile: { sumMs: 0, countMs: 0, sumLoss: 0, countNodes: 0, bestMs: Infinity, bestSystemId: null },
	}

	for (const [systemId, list] of bySystem) {
		const { primaryTriNet } = partitionSystemMonitors(list, sharedCounts)
		for (const slot of primaryTriNet) {
			const bucket = acc[slot.carrier]
			const live = liveBySystem?.[systemId]?.[slot.monitor.id]
			const us = live?.res_avg && live.res_avg > 0 ? live.res_avg : slot.monitor.res || slot.monitor.resAvg1h
			const loss = live ? live.loss : slot.monitor.loss1h || 0
			bucket.countNodes += 1
			bucket.sumLoss += loss
			if (us > 0) {
				const ms = us / 1000
				bucket.sumMs += ms
				bucket.countMs += 1
				if (ms < bucket.bestMs) {
					bucket.bestMs = ms
					bucket.bestSystemId = systemId
				}
			}
		}
	}

	const result = {} as Record<TriNetCarrierId, FleetCarrierSummary>
	for (const carrier of TRI_NET_ORDER) {
		const b = acc[carrier]
		const avgMs = b.countMs > 0 ? b.sumMs / b.countMs : null
		const lossPct = b.countNodes > 0 ? Math.round((b.sumLoss / b.countNodes) * 10) / 10 : null
		const latLevel = latencyQualityFor("icmp", avgMs !== null ? avgMs * 1000 : undefined)
		const lossLvl = lossPct !== null ? lossQuality(lossPct) : "idle"
		result[carrier] = {
			carrier,
			avgMs,
			bestMs: Number.isFinite(b.bestMs) ? b.bestMs : null,
			bestSystemId: b.bestSystemId,
			lossPct,
			nodeCount: b.countNodes,
			level: worstQualityLevel(latLevel, lossLvl),
		}
	}
	return result
}
