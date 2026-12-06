import { useEffect, useMemo, useRef, useState } from "react"
import type { RecordSubscription } from "pocketbase"
import { pb } from "@/lib/api"
import { getMonitorStats } from "@/lib/network-monitor-utils"
import type { MonitorSeriesPoint } from "@/lib/carrier-utils"
import type { RawMonitorStatsRecord } from "@/types"

export type DashboardProbeWindow = "1h" | "6h" | "24h"

export const PROBE_WINDOW_CONFIG: Record<
	DashboardProbeWindow,
	{ label: string; type: "1m" | "10m" | "20m"; lookbackMs: number; maxPoints: number; bucketCount: number }
> = {
	"1h": { label: "1H", type: "1m", lookbackMs: 60 * 60 * 1000, maxPoints: 72, bucketCount: 30 },
	"6h": { label: "6H", type: "10m", lookbackMs: 6 * 60 * 60 * 1000, maxPoints: 48, bucketCount: 30 },
	"24h": { label: "24H", type: "20m", lookbackMs: 24 * 60 * 60 * 1000, maxPoints: 78, bucketCount: 30 },
}

function toSeriesPoint(raw: RawMonitorStatsRecord): MonitorSeriesPoint {
	const s = getMonitorStats(raw)
	return {
		ts: Number(raw.created),
		avgMs: s.res_avg > 0 ? s.res_avg / 1000 : 0,
		minMs: s.res_min > 0 ? s.res_min / 1000 : 0,
		maxMs: s.res_max > 0 ? s.res_max / 1000 : 0,
		lossPct: s.loss,
		total: raw.total_count,
		success: raw.success_count,
	}
}

/**
 * Batch-fetches recent `network_monitor_stats` across all monitored servers in a single
 * indexed query (`idx_nms_type_created`) and streams incremental updates via PocketBase SSE.
 */
export function useDashboardMonitorStats(options: { enabled: boolean; window: DashboardProbeWindow }) {
	const { enabled, window: windowKey } = options
	const cfg = PROBE_WINDOW_CONFIG[windowKey]

	const [seriesByMonitor, setSeriesByMonitor] = useState<Record<string, MonitorSeriesPoint[]>>({})
	const [isLoading, setIsLoading] = useState(false)
	const pendingRef = useRef<RawMonitorStatsRecord[]>([])
	const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

	useEffect(() => {
		if (!enabled) {
			setIsLoading(false)
			return
		}
		let cancelled = false
		setIsLoading(true)

		const sinceMs = Date.now() - cfg.lookbackMs
		pb.collection<RawMonitorStatsRecord>("network_monitor_stats")
			.getFullList({
				filter: pb.filter("type={:type} && created>{:since}", {
					type: cfg.type,
					since: sinceMs,
				}),
				fields: "monitor,res_min,res_max,res_sum,success_count,total_count,created",
				sort: "created",
				skipTotal: true,
			})
			.then((rows) => {
				if (cancelled) return
				const grouped: Record<string, MonitorSeriesPoint[]> = {}
				for (const row of rows) {
					const pt = toSeriesPoint(row)
					const list = grouped[row.monitor]
					if (list) list.push(pt)
					else grouped[row.monitor] = [pt]
				}
				for (const id of Object.keys(grouped)) {
					if (grouped[id].length > cfg.maxPoints) {
						grouped[id] = grouped[id].slice(-cfg.maxPoints)
					}
				}
				setSeriesByMonitor(grouped)
				setIsLoading(false)
			})
			.catch(() => {
				if (!cancelled) setIsLoading(false)
			})

		return () => {
			cancelled = true
		}
	}, [enabled, cfg.type, cfg.lookbackMs, cfg.maxPoints])

	// Live append for matching retention tier
	useEffect(() => {
		if (!enabled) return
		let unsubscribe: (() => void) | undefined
		let cancelled = false

		const flush = () => {
			timerRef.current = null
			if (pendingRef.current.length === 0) return
			const batch = pendingRef.current
			pendingRef.current = []
			const cutoff = Date.now() - cfg.lookbackMs

			setSeriesByMonitor((prev) => {
				const next = { ...prev }
				for (const raw of batch) {
					const pt = toSeriesPoint(raw)
					const existing = next[raw.monitor] ? [...next[raw.monitor]] : []
					const idx = existing.findIndex((item) => item.ts === pt.ts)
					if (idx >= 0) existing[idx] = pt
					else existing.push(pt)
					const trimmed = existing.filter((item) => item.ts >= cutoff).sort((a, b) => a.ts - b.ts)
					next[raw.monitor] = trimmed.length > cfg.maxPoints ? trimmed.slice(-cfg.maxPoints) : trimmed
				}
				return next
			})
		}

		pb.collection<RawMonitorStatsRecord>("network_monitor_stats")
			.subscribe(
				"*",
				(event: RecordSubscription<RawMonitorStatsRecord & { type?: string }>) => {
					if (event.action === "delete") return
					if (event.record.type && event.record.type !== cfg.type) return
					pendingRef.current.push(event.record)
					if (!timerRef.current) {
						timerRef.current = setTimeout(flush, 600)
					}
				},
				{
					filter: pb.filter("type={:type}", { type: cfg.type }),
					fields: "monitor,type,res_min,res_max,res_sum,success_count,total_count,created",
				}
			)
			.then((unsub) => {
				if (cancelled) {
					unsub()
					return
				}
				unsubscribe = unsub
			})
			.catch(() => {})

		return () => {
			cancelled = true
			if (timerRef.current) {
				clearTimeout(timerRef.current)
				timerRef.current = null
			}
			pendingRef.current = []
			unsubscribe?.()
		}
	}, [enabled, cfg.type, cfg.lookbackMs, cfg.maxPoints])

	return useMemo(() => ({ seriesByMonitor, isLoading }), [seriesByMonitor, isLoading])
}
