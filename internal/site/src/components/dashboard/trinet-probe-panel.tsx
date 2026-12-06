import { memo, useMemo, useState } from "react"
import { RadioIcon, ActivityIcon } from "lucide-react"
import {
	CARRIER_META,
	computeMonitorMetrics,
	formatLatencyMs,
	partitionSystemMonitors,
	type MonitorSeriesPoint,
	type TriNetCarrierId,
} from "@/lib/carrier-utils"
import { getMonitorLabel, getMonitorTarget } from "@/lib/network-monitor-utils"
import { type QualityLevel, latencyQualityFor, lossQuality } from "@/lib/probe-quality"
import { cn, formatMicroseconds } from "@/lib/utils"
import type { MonitorStats, NetworkMonitorRecord } from "@/types"
import type { DashboardProbeWindow } from "@/lib/use-dashboard-monitor-stats"

interface TriNetProbePanelProps {
	monitors: NetworkMonitorRecord[]
	sharedTargetCounts?: Map<string, number>
	seriesByMonitor?: Record<string, MonitorSeriesPoint[]>
	liveMonitorStats?: Record<string, MonitorStats>
	isOnline: boolean
	hasRealtime: boolean
	windowKey: DashboardProbeWindow
	isSeriesLoading?: boolean
}

interface HealthBucket {
	ts: number
	avgMs: number
	lossPct: number
	hasData: boolean
	level: "good" | "mid" | "warn" | "bad" | "empty"
}

const BUCKET_COUNT = 28
const SVG_W = 280
const SVG_H = 56
const PAD_X = 3
const PAD_TOP = 6
const PAD_BOT = 5

const QUALITY_DOT_CLASS: Record<QualityLevel, string> = {
	good: "bg-emerald-500 dark:bg-emerald-400",
	warn: "bg-amber-500 dark:bg-amber-400",
	bad: "bg-rose-500 dark:bg-rose-400",
	idle: "bg-slate-300 dark:bg-slate-600",
}

const BUCKET_BAR_CLASS: Record<HealthBucket["level"], string> = {
	good: "bg-emerald-500/85 dark:bg-emerald-400/85",
	mid: "bg-sky-500/80 dark:bg-sky-400/80",
	warn: "bg-amber-500/90 dark:bg-amber-400/90",
	bad: "bg-rose-500/90 dark:bg-rose-400/90",
	empty: "bg-slate-200/80 dark:bg-slate-800/80",
}

function formatShortTime(ts: number): string {
	const d = new Date(ts)
	return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
}

/** Build smooth polyline points string for one carrier series on a shared [tMin, tMax] × [0, yMax] frame. */
function buildSeriesCoords(
	points: MonitorSeriesPoint[],
	tMin: number,
	tSpan: number,
	yMax: number
): { x: number; y: number; ts: number; ms: number; lossPct: number }[] {
	const innerW = SVG_W - PAD_X * 2
	const innerH = SVG_H - PAD_TOP - PAD_BOT
	const coords: { x: number; y: number; ts: number; ms: number; lossPct: number }[] = []

	for (const pt of points) {
		if (pt.avgMs <= 0 || pt.success <= 0) continue
		const nx = tSpan > 0 ? (pt.ts - tMin) / tSpan : 1
		const clampedX = Math.max(0, Math.min(1, nx))
		const clampedY = Math.max(0, Math.min(1, pt.avgMs / yMax))
		coords.push({
			x: PAD_X + clampedX * innerW,
			y: PAD_TOP + (1 - clampedY) * innerH,
			ts: pt.ts,
			ms: pt.avgMs,
			lossPct: pt.lossPct,
		})
	}
	return coords
}

/** Aggregate all active primary series into N time-aligned vertical stability & latency bars. */
function buildHealthBuckets(
	seriesList: MonitorSeriesPoint[][],
	tMin: number,
	tMax: number,
	yMax: number
): HealthBucket[] {
	const span = Math.max(1, tMax - tMin)
	const buckets: HealthBucket[] = []

	for (let i = 0; i < BUCKET_COUNT; i++) {
		const start = tMin + (span * i) / BUCKET_COUNT
		const end = tMin + (span * (i + 1)) / BUCKET_COUNT
		let sumMs = 0
		let countMs = 0
		let totalProbes = 0
		let successProbes = 0

		for (const series of seriesList) {
			for (const pt of series) {
				if (pt.ts >= start && (i === BUCKET_COUNT - 1 ? pt.ts <= end : pt.ts < end)) {
					totalProbes += pt.total
					successProbes += pt.success
					if (pt.avgMs > 0 && pt.success > 0) {
						sumMs += pt.avgMs
						countMs += 1
					}
				}
			}
		}

		if (totalProbes === 0) {
			buckets.push({ ts: Math.round((start + end) / 2), avgMs: 0, lossPct: 0, hasData: false, level: "empty" })
			continue
		}

		const lossPct = Math.round(((totalProbes - successProbes) / totalProbes) * 1000) / 10
		const avgMs = countMs > 0 ? sumMs / countMs : 0
		let level: HealthBucket["level"] = "good"
		if (lossPct > 20 || (countMs === 0 && totalProbes > 0)) {
			level = "bad"
		} else if (lossPct > 0 || avgMs > 280) {
			level = "warn"
		} else if (avgMs > 100) {
			level = "mid"
		}

		buckets.push({
			ts: Math.round((start + end) / 2),
			avgMs,
			lossPct,
			hasData: true,
			level,
		})
	}

	// Ensure relative bar heights remain visually informative even for low-latency domestic nodes
	void yMax
	return buckets
}

export const TriNetProbePanel = memo(function TriNetProbePanel({
	monitors,
	sharedTargetCounts,
	seriesByMonitor,
	liveMonitorStats,
	isOnline,
	hasRealtime,
	windowKey,
	isSeriesLoading,
}: TriNetProbePanelProps) {
	const [activeCarrier, setActiveCarrier] = useState<TriNetCarrierId | null>(null)
	const [hoverRatio, setHoverRatio] = useState<number | null>(null)

	const { primaryTriNet, secondaryProbes } = useMemo(
		() => partitionSystemMonitors(monitors, sharedTargetCounts),
		[monitors, sharedTargetCounts]
	)

	const slotMetrics = useMemo(() => {
		return primaryTriNet.map((slot) => {
			const points = seriesByMonitor?.[slot.monitor.id] ?? []
			const live = isOnline ? liveMonitorStats?.[slot.monitor.id] : undefined
			const metrics = computeMonitorMetrics(slot.monitor, points, live)
			return {
				...slot,
				points,
				metrics,
			}
		})
	}, [primaryTriNet, seriesByMonitor, liveMonitorStats, isOnline])

	// Shared chart frame across the node's 三网 series
	const chartModel = useMemo(() => {
		if (slotMetrics.length === 0) return null

		let tMin = Infinity
		let tMax = -Infinity
		let maxMs = 0

		for (const slot of slotMetrics) {
			for (const pt of slot.points) {
				if (pt.ts < tMin) tMin = pt.ts
				if (pt.ts > tMax) tMax = pt.ts
				if (pt.avgMs > maxMs) maxMs = pt.avgMs
			}
			if (slot.metrics.currentMs && slot.metrics.currentMs > maxMs) {
				maxMs = slot.metrics.currentMs
			}
		}

		if (!Number.isFinite(tMin) || !Number.isFinite(tMax)) {
			const now = Date.now()
			tMin = now - 3600_000
			tMax = now
		}

		const tSpan = Math.max(60_000, tMax - tMin)
		const yMax = Math.max(20, Math.ceil((maxMs * 1.18) / 10) * 10)

		const lines = slotMetrics.map((slot) => ({
			carrier: slot.carrier,
			coords: buildSeriesCoords(slot.points, tMin, tSpan, yMax),
			points: slot.points,
		}))

		const buckets = buildHealthBuckets(
			slotMetrics.map((s) => s.points),
			tMin,
			tMax,
			yMax
		)

		const hasTrend = lines.some((l) => l.coords.length >= 2)
		return { tMin, tMax, tSpan, yMax, lines, buckets, hasTrend }
	}, [slotMetrics])

	// Compute hovered crosshair readings
	const hoverInfo = useMemo(() => {
		if (hoverRatio === null || !chartModel || !chartModel.hasTrend) return null
		const targetTs = chartModel.tMin + chartModel.tSpan * hoverRatio
		const x = PAD_X + hoverRatio * (SVG_W - PAD_X * 2)

		const readings = chartModel.lines.map((line) => {
			if (line.coords.length === 0) return { carrier: line.carrier, pt: null }
			let best = line.coords[0]
			let bestDist = Math.abs(best.ts - targetTs)
			for (let i = 1; i < line.coords.length; i++) {
				const d = Math.abs(line.coords[i].ts - targetTs)
				if (d < bestDist) {
					bestDist = d
					best = line.coords[i]
				}
			}
			return { carrier: line.carrier, pt: best }
		})

		return { x, ts: targetTs, readings }
	}, [hoverRatio, chartModel])

	// Worst packet loss summary across primary 三网
	const worstLoss = useMemo(() => {
		if (slotMetrics.length === 0) return null
		return Math.max(...slotMetrics.map((s) => s.metrics.lossPct))
	}, [slotMetrics])

	// Case 1: Node has 三网 primary probes -> Rich Three-Network Chart + Vertical Stability Bars
	if (slotMetrics.length > 0 && chartModel) {
		const lossBadgeClass =
			worstLoss !== null && worstLoss > 20
				? "bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/25"
				: worstLoss !== null && worstLoss > 0
					? "bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25"
					: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25"

		return (
			<div className="flex flex-col gap-2.5 p-3 rounded-2xl bg-secondary/25 dark:bg-slate-900/35 border border-border/50">
				{/* Section Header */}
				<div className="flex items-center justify-between gap-2 text-[11px]">
					<div className="flex items-center gap-1.5 text-muted-foreground font-semibold">
						<RadioIcon className="size-3 text-sky-500 shrink-0" />
						<span>三网延迟 · 丢包</span>
						<span className="px-1.5 py-0.2 rounded-md bg-background/80 border border-border/60 text-[9.5px] font-medium text-muted-foreground uppercase">
							{windowKey}
						</span>
					</div>
					{worstLoss !== null && (
						<span className={cn("px-2 py-0.5 rounded-full text-[10px] font-semibold border tabular-nums", lossBadgeClass)}>
							{worstLoss === 0 ? "0% 丢包" : `最高丢包 ${worstLoss}%`}
						</span>
					)}
				</div>

				{/* 3-Column 三网 Compact Metric Strip (电信 / 联通 / 移动) */}
				<div
					className={cn(
						"grid gap-1.5",
						slotMetrics.length === 1 ? "grid-cols-1" : slotMetrics.length === 2 ? "grid-cols-2" : "grid-cols-3"
					)}
				>
					{slotMetrics.map(({ carrier, monitor, metrics }) => {
						const meta = CARRIER_META[carrier]
						const isSelected = activeCarrier === carrier
						const isDimmed = activeCarrier !== null && !isSelected

						return (
							<button
								key={monitor.id}
								type="button"
								onClick={(e) => {
									e.stopPropagation()
									setActiveCarrier((prev) => (prev === carrier ? null : carrier))
								}}
								onMouseEnter={() => setActiveCarrier(carrier)}
								onMouseLeave={() => setActiveCarrier(null)}
								title={`${getMonitorLabel(monitor)} (${getMonitorTarget(monitor)}) · 均值 ${formatLatencyMs(metrics.avgMs)} · 抖动 ${formatLatencyMs(metrics.jitterMs)}`}
								className={cn(
									"relative z-10 flex flex-col gap-0.5 px-2 py-1.5 rounded-xl border text-left transition-all",
									isSelected
										? "bg-card border-sky-400/70 shadow-2xs"
										: "bg-card/80 dark:bg-slate-900/70 border-border/60 hover:border-border",
									isDimmed && "opacity-55"
								)}
							>
								<div className="flex items-center justify-between gap-1">
									<span className="inline-flex items-center gap-1 text-[10px] font-semibold text-foreground/90">
										<span className={cn("size-1.5 rounded-full shrink-0", meta.dotClass)} />
										{meta.label}
									</span>
									<span
										className={cn(
											"text-[9.5px] font-semibold tabular-nums",
											metrics.lossPct > 20
												? "text-rose-600 dark:text-rose-400"
												: metrics.lossPct > 0
													? "text-amber-600 dark:text-amber-400"
													: "text-muted-foreground/75"
										)}
									>
										{metrics.lossPct}%
									</span>
								</div>

								<div className="flex items-baseline justify-between gap-1">
									<span className="text-[12.5px] font-bold text-foreground tabular-nums leading-tight">
										{formatLatencyMs(metrics.currentMs ?? metrics.avgMs)}
									</span>
									{metrics.jitterMs !== null && (
										<span className="text-[9px] text-muted-foreground tabular-nums truncate">
											±{metrics.jitterMs < 10 ? metrics.jitterMs.toFixed(1) : Math.round(metrics.jitterMs)}
										</span>
									)}
								</div>
							</button>
						)
					})}
				</div>

				{/* Multi-Line 三网 Latency Trend Chart (Lightweight 60FPS SVG) */}
				<div
					className="relative z-10 rounded-xl bg-background/75 dark:bg-slate-950/60 border border-border/50 px-1.5 pt-1.5 pb-1"
					onClick={(e) => e.stopPropagation()}
				>
					{hoverInfo && (
						<div className="flex items-center justify-between gap-1 px-1 pb-1 text-[9.5px] tabular-nums">
							<span className="text-muted-foreground font-medium">{formatShortTime(hoverInfo.ts)}</span>
							<div className="flex items-center gap-2">
								{hoverInfo.readings.map(({ carrier, pt }) => (
									<span key={carrier} className="inline-flex items-center gap-1 text-foreground font-semibold">
										<span className={cn("size-1.5 rounded-full", CARRIER_META[carrier].dotClass)} />
										{pt ? formatLatencyMs(pt.ms) : "—"}
									</span>
								))}
							</div>
						</div>
					)}

					{isSeriesLoading && !chartModel.hasTrend ? (
						<div className="h-[56px] w-full rounded-lg bg-gradient-to-r from-secondary/50 via-secondary/90 to-secondary/50 animate-pulse" />
					) : chartModel.hasTrend ? (
						<svg
							viewBox={`0 0 ${SVG_W} ${SVG_H}`}
							className="w-full h-[56px] block overflow-visible"
							onMouseMove={(e) => {
								const rect = e.currentTarget.getBoundingClientRect()
								if (rect.width <= 0) return
								const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
								setHoverRatio(ratio)
							}}
							onMouseLeave={() => setHoverRatio(null)}
							role="img"
							aria-label="三网延迟趋势折线图"
						>
							{/* Horizontal reference guides */}
							<line
								x1={PAD_X}
								y1={PAD_TOP}
								x2={SVG_W - PAD_X}
								y2={PAD_TOP}
								className="stroke-border/60"
								strokeDasharray="2 3"
								strokeWidth="0.7"
							/>
							<line
								x1={PAD_X}
								y1={SVG_H / 2}
								x2={SVG_W - PAD_X}
								y2={SVG_H / 2}
								className="stroke-border/45"
								strokeDasharray="2 3"
								strokeWidth="0.7"
							/>
							<line
								x1={PAD_X}
								y1={SVG_H - PAD_BOT}
								x2={SVG_W - PAD_X}
								y2={SVG_H - PAD_BOT}
								className="stroke-border/60"
								strokeWidth="0.7"
							/>

							{/* Carrier Curves */}
							{chartModel.lines.map((line) => {
								if (line.coords.length < 2) return null
								const meta = CARRIER_META[line.carrier]
								const isDimmed = activeCarrier !== null && activeCarrier !== line.carrier
								const isFocused = activeCarrier === line.carrier
								const d = line.coords.map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ")
								const areaD = `${d} L${line.coords[line.coords.length - 1].x.toFixed(1)},${SVG_H - PAD_BOT} L${line.coords[0].x.toFixed(1)},${SVG_H - PAD_BOT} Z`

								return (
									<g key={line.carrier} opacity={isDimmed ? 0.2 : 1} className="transition-opacity duration-150">
										{isFocused && <path d={areaD} fill={meta.color} fillOpacity={0.14} />}
										<path
											d={d}
											fill="none"
											stroke={meta.color}
											strokeWidth={isFocused ? 2 : 1.45}
											strokeLinecap="round"
											strokeLinejoin="round"
										/>
									</g>
								)
							})}

							{/* Interactive Crosshair */}
							{hoverInfo && (
								<g>
									<line
										x1={hoverInfo.x}
										y1={PAD_TOP - 2}
										x2={hoverInfo.x}
										y2={SVG_H - PAD_BOT}
										className="stroke-sky-500/70"
										strokeWidth="1"
										strokeDasharray="2 2"
									/>
									{hoverInfo.readings.map(({ carrier, pt }) =>
										pt ? (
											<circle
												key={carrier}
												cx={pt.x}
												cy={pt.y}
												r={2.8}
												fill={CARRIER_META[carrier].color}
												className="stroke-background"
												strokeWidth="1.2"
											/>
										) : null
									)}
								</g>
							)}

							{/* Compact Y-Axis Max Label */}
							<text
								x={SVG_W - PAD_X - 1}
								y={PAD_TOP + 8}
								textAnchor="end"
								className="fill-muted-foreground/80 text-[8.5px] font-medium tabular-nums"
							>
								{chartModel.yMax}ms
							</text>
						</svg>
					) : (
						<div className="h-[46px] flex items-center justify-center text-[10px] text-muted-foreground">
							等待历史采样积累…
						</div>
					)}

					{/* Bottom Vertical Stability & Latency History Bars (28 time buckets) */}
					<div
						className="mt-1.5 pt-1.5 border-t border-border/40 flex items-end gap-[2.5px] h-[20px]"
						aria-label="三网历史丢包与波动柱状条"
					>
						{chartModel.buckets.map((bucket, idx) => {
							const ratio = bucket.hasData
								? Math.max(0.28, Math.min(1, bucket.avgMs > 0 ? bucket.avgMs / chartModel.yMax : 0.95))
								: 0.25
							return (
								<div
									key={idx}
									title={
										bucket.hasData
											? `${formatShortTime(bucket.ts)} · 均值 ${formatLatencyMs(bucket.avgMs)} · 丢包 ${bucket.lossPct}%`
											: `${formatShortTime(bucket.ts)} · 无采样`
									}
									style={{ height: `${Math.round(ratio * 100)}%` }}
									className={cn("flex-1 rounded-[2px] transition-all duration-200", BUCKET_BAR_CLASS[bucket.level])}
								/>
							)
						})}
					</div>
				</div>

				{/* Secondary Non-TriNet Probes (e.g. AliDNS / TencentDNS / BaiduDNS) */}
				{secondaryProbes.length > 0 && (
					<div className="flex items-center gap-1.5 flex-wrap pt-0.5">
						{secondaryProbes.slice(0, 4).map((mon) => {
							const live = isOnline ? liveMonitorStats?.[mon.id] : undefined
							const us = live?.res_avg ?? mon.res
							const loss = live ? Math.round(live.loss * 10) / 10 : mon.loss1h || 0
							const level = loss > 20 ? "bad" : loss > 0 ? "warn" : latencyQualityFor(mon.protocol, us)
							return (
								<span
									key={mon.id}
									title={`${getMonitorLabel(mon)} (${getMonitorTarget(mon)}) · 丢包 ${loss}%`}
									className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-background/80 dark:bg-slate-900/70 border border-border/50 text-[10px] text-muted-foreground tabular-nums"
								>
									<span className={cn("size-1.5 rounded-full shrink-0", QUALITY_DOT_CLASS[level])} />
									<span className="truncate max-w-[74px] text-foreground/85 font-medium">{getMonitorLabel(mon)}</span>
									<span>{us ? formatMicroseconds(us) : `${loss}%`}</span>
								</span>
							)
						})}
					</div>
				)}
			</div>
		)
	}

	// Case 2: Node has non-三网 probes only
	if (secondaryProbes.length > 0) {
		return (
			<div className="flex flex-col gap-2 p-3 rounded-2xl bg-secondary/25 dark:bg-slate-900/35 border border-border/50">
				<div className="flex items-center justify-between text-[11px]">
					<div className="flex items-center gap-1.5 text-muted-foreground font-semibold">
						<RadioIcon className="size-3 text-sky-500 shrink-0" />
						<span>网络探针</span>
					</div>
					<span className="text-[10px] text-muted-foreground">{secondaryProbes.length} 项</span>
				</div>
				<div className="flex flex-col gap-1.5">
					{secondaryProbes.slice(0, 4).map((mon) => {
						const live = isOnline ? liveMonitorStats?.[mon.id] : undefined
						const us = live?.res_avg ?? mon.res
						const loss = live ? Math.round(live.loss * 10) / 10 : mon.loss1h || 0
						const level = lossQuality(loss) !== "good" ? lossQuality(loss) : latencyQualityFor(mon.protocol, us)
						return (
							<div key={mon.id} className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
								<span className="inline-flex items-center gap-1.5 truncate text-foreground font-medium">
									<span className={cn("size-1.5 rounded-full shrink-0", QUALITY_DOT_CLASS[level])} />
									<span className="truncate">{getMonitorLabel(mon)}</span>
								</span>
								<div className="flex items-center gap-2 shrink-0">
									<span className="font-semibold text-foreground">{us ? formatMicroseconds(us) : "—"}</span>
									<span className="text-[10px] text-muted-foreground w-9 text-right">{loss}%</span>
								</div>
							</div>
						)
					})}
				</div>
			</div>
		)
	}

	// Case 3: No probes configured on this node yet
	return (
		<div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl bg-secondary/25 dark:bg-slate-900/35 border border-border/50 text-[11px]">
			<div className="flex items-center gap-1.5 min-w-0">
				<ActivityIcon
					className={cn(
						"size-3.5 shrink-0",
						hasRealtime ? "text-emerald-500" : "text-muted-foreground/60"
					)}
				/>
				<span className="text-muted-foreground font-medium truncate">
					{hasRealtime ? "实时遥测在线 · 未绑定三网探针" : "尚未配置网络探针"}
				</span>
			</div>
			<span className="text-[10px] text-muted-foreground/80 tabular-nums shrink-0">
				{hasRealtime ? "1s 实时" : "待配置"}
			</span>
		</div>
	)
})
