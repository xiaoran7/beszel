import { memo, useMemo } from "react"
import { ArrowDownIcon, ArrowUpIcon, ActivityIcon, CpuIcon, MemoryStickIcon, ServerIcon, TrendingUpIcon } from "lucide-react"
import { useStore } from "@nanostores/react"
import { pb } from "@/lib/api"
import {
	CARRIER_META,
	TRI_NET_ORDER,
	computeFleetTriNetSummary,
	formatLatencyMs,
} from "@/lib/carrier-utils"
import { SystemStatus, Unit } from "@/lib/enums"
import { $userSettings } from "@/lib/stores"
import { deriveSystemCardStats, type RealtimeSystemMetrics } from "@/lib/system-card-stats"
import { cn, formatBytes } from "@/lib/utils"
import type { NetworkMonitorRecord, SystemDetailsRecord, SystemRecord } from "@/types"

interface DashboardMetricsHeaderProps {
	systems: SystemRecord[]
	upCount: number
	downCount: number
	monitors: NetworkMonitorRecord[]
	realtimeMetrics: Record<string, RealtimeSystemMetrics>
	systemDetails: Record<string, SystemDetailsRecord>
}

function formatCompactBytes(bytes: number, perSecond: boolean, unit = Unit.Bytes): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return perSecond ? "0 B/s" : "0 B"
	const formatted = formatBytes(bytes, perSecond, unit)
	const digits = formatted.value >= 100 ? 0 : formatted.value >= 10 ? 1 : 2
	return `${formatted.value.toFixed(digits)} ${formatted.unit}`
}

export const DashboardMetricsHeader = memo(function DashboardMetricsHeader({
	systems,
	upCount,
	downCount,
	monitors,
	realtimeMetrics,
	systemDetails,
}: DashboardMetricsHeaderProps) {
	const unitNet = useStore($userSettings, { keys: ["unitNet"] }).unitNet
	const totalCount = systems.length
	const safeUpCount = upCount
	const safeDownCount = downCount

	const userName = pb.authStore.record?.name || pb.authStore.record?.email?.split("@")[0] || "Sensei"

	const greeting = useMemo(() => {
		const hour = new Date().getHours()
		if (hour >= 5 && hour < 12) return `Good morning, ${userName}.`
		if (hour >= 12 && hour < 18) return `Good afternoon, ${userName}.`
		if (hour >= 18 && hour < 22) return `Good evening, ${userName}.`
		return `Good night, ${userName}.`
	}, [userName])

	const overallUptime = useMemo(() => {
		if (totalCount === 0) return "—"
		return `${((safeUpCount / totalCount) * 100).toFixed(1)}%`
	}, [safeUpCount, totalCount])

	// Aggregate live cluster throughput, total boot traffic, and CPU/Mem averages
	const fleetTelemetry = useMemo(() => {
		let upRate = 0
		let downRate = 0
		let totalOut = 0
		let totalIn = 0
		let cpuSum = 0
		let memSum = 0
		let onlineSampleCount = 0
		const onlineIds = new Set<string>()
		const liveBySystem: Record<string, RealtimeSystemMetrics["Monitors"]> = {}

		for (const sys of systems) {
			if (sys.status === SystemStatus.Up) {
				onlineIds.add(sys.id)
				const rt = realtimeMetrics[sys.id]
				liveBySystem[sys.id] = rt?.Monitors
				const stats = deriveSystemCardStats(sys, rt, systemDetails[sys.id])
				cpuSum += stats.cpu
				memSum += stats.memory
				onlineSampleCount += 1
				if (stats.sentBytesPerSec) upRate += stats.sentBytesPerSec
				if (stats.recvBytesPerSec) downRate += stats.recvBytesPerSec
				if (stats.totalOutBytes) totalOut += stats.totalOutBytes
				if (stats.totalInBytes) totalIn += stats.totalInBytes
			}
		}

		return {
			upRate,
			downRate,
			totalOut,
			totalIn,
			avgCpu: onlineSampleCount > 0 ? cpuSum / onlineSampleCount : 0,
			avgMem: onlineSampleCount > 0 ? memSum / onlineSampleCount : 0,
			onlineIds,
			liveBySystem,
		}
	}, [systems, realtimeMetrics, systemDetails])

	const triNetSummary = useMemo(
		() => computeFleetTriNetSummary(monitors, fleetTelemetry.onlineIds, fleetTelemetry.liveBySystem),
		[monitors, fleetTelemetry.onlineIds, fleetTelemetry.liveBySystem]
	)

	const hasAnyTriNet = useMemo(
		() => TRI_NET_ORDER.some((c) => triNetSummary[c].nodeCount > 0),
		[triNetSummary]
	)

	return (
		<div className="flex flex-col gap-5">
			{/* Greeting Banner */}
			<div className="relative flex flex-col md:flex-row md:items-center justify-between gap-3 py-0.5">
				<div className="flex flex-col z-10">
					<h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-foreground font-sans">
						{greeting}
					</h1>
					<p className="text-sm text-muted-foreground mt-1 font-normal">
						{totalCount === 0 ? (
							"No servers connected. Connect your first server to start monitoring."
						) : (
							<>
								All systems at a glance.{" "}
								<strong className="text-foreground font-semibold">
									{safeUpCount} / {totalCount}
								</strong>{" "}
								nodes are <span className="text-emerald-600 dark:text-emerald-400 font-medium">online</span>
								{safeDownCount > 0 && (
									<>
										{" "}
										· <span className="text-rose-500 font-medium">{safeDownCount} offline</span>
									</>
								)}
								.
							</>
						)}
					</p>
				</div>
			</div>

			{/* 6 Summary Metric Cards: Fleet Health + Traffic + Three-Network (三网) Telemetry */}
			<div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
				{/* 1. Online Nodes */}
				<div className="flex flex-col justify-between gap-2 p-3.5 rounded-2xl bg-card/95 border border-border/80 shadow-2xs hover:shadow-xs transition-all">
					<div className="flex items-center justify-between gap-2">
						<span className="text-xs font-medium text-muted-foreground">节点在线</span>
						<span className="flex items-center justify-center size-7 rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400">
							<ServerIcon className="size-3.5" />
						</span>
					</div>
					<div className="flex items-baseline justify-between gap-2">
						<span className="text-xl font-semibold tracking-tight text-foreground tabular-nums leading-none">
							{safeUpCount}
							<span className="text-sm font-normal text-muted-foreground"> / {totalCount}</span>
						</span>
						<span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
							<span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
							{overallUptime}
						</span>
					</div>
				</div>

				{/* 2. Live Cluster Bandwidth */}
				<div className="flex flex-col justify-between gap-2 p-3.5 rounded-2xl bg-card/95 border border-border/80 shadow-2xs hover:shadow-xs transition-all">
					<div className="flex items-center justify-between gap-2">
						<span className="text-xs font-medium text-muted-foreground">实时总带宽</span>
						<span className="flex items-center justify-center size-7 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
							<ActivityIcon className="size-3.5" />
						</span>
					</div>
					<div className="flex flex-col gap-0.5 text-[11.5px] font-semibold tabular-nums leading-snug">
						<div className="flex items-center justify-between gap-1 text-emerald-600 dark:text-emerald-400">
							<span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-muted-foreground">
								<ArrowUpIcon className="size-2.5 text-emerald-500" />
								上行
							</span>
							<span className="truncate">{formatCompactBytes(fleetTelemetry.upRate, true, unitNet)}</span>
						</div>
						<div className="flex items-center justify-between gap-1 text-sky-600 dark:text-sky-400">
							<span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-muted-foreground">
								<ArrowDownIcon className="size-2.5 text-sky-500" />
								下行
							</span>
							<span className="truncate">{formatCompactBytes(fleetTelemetry.downRate, true, unitNet)}</span>
						</div>
					</div>
				</div>

				{/* 3. Cumulative Fleet Transfer */}
				<div className="flex flex-col justify-between gap-2 p-3.5 rounded-2xl bg-card/95 border border-border/80 shadow-2xs hover:shadow-xs transition-all">
					<div className="flex items-center justify-between gap-2">
						<span className="text-xs font-medium text-muted-foreground">累计流量</span>
						<span className="flex items-center justify-center size-7 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
							<TrendingUpIcon className="size-3.5" />
						</span>
					</div>
					<div className="flex flex-col gap-0.5 text-[11.5px] font-semibold tabular-nums leading-snug text-foreground">
						<div className="flex items-center justify-between gap-1">
							<span className="text-[10px] font-medium text-muted-foreground">出站</span>
							<span className="truncate">{formatCompactBytes(fleetTelemetry.totalOut, false, unitNet)}</span>
						</div>
						<div className="flex items-center justify-between gap-1">
							<span className="text-[10px] font-medium text-muted-foreground">入站</span>
							<span className="truncate">{formatCompactBytes(fleetTelemetry.totalIn, false, unitNet)}</span>
						</div>
					</div>
				</div>

				{/* 4-6. 三网全局延迟与丢包概览 (or CPU/Mem/Uptime fallback when no ISP monitors exist) */}
				{hasAnyTriNet ? (
					TRI_NET_ORDER.map((carrier) => {
						const meta = CARRIER_META[carrier]
						const summary = triNetSummary[carrier]
						const lossText = summary.lossPct !== null ? `${summary.lossPct}% 丢包` : "—"
						return (
							<div
								key={carrier}
								className="flex flex-col justify-between gap-2 p-3.5 rounded-2xl bg-card/95 border border-border/80 shadow-2xs hover:shadow-xs transition-all"
							>
								<div className="flex items-center justify-between gap-2">
									<span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
										<span className={cn("size-2 rounded-full", meta.dotClass)} />
										{meta.label}均值
									</span>
									<span className="text-[10px] font-medium text-muted-foreground/80 tabular-nums">
										{summary.nodeCount} 节点
									</span>
								</div>
								<div className="flex items-baseline justify-between gap-1.5">
									<span className="text-xl font-semibold tracking-tight text-foreground tabular-nums leading-none">
										{formatLatencyMs(summary.avgMs)}
									</span>
									<span
										className={cn(
											"text-[10.5px] font-medium tabular-nums truncate",
											summary.lossPct !== null && summary.lossPct > 10
												? "text-rose-600 dark:text-rose-400"
												: summary.lossPct !== null && summary.lossPct > 0
													? "text-amber-600 dark:text-amber-400"
													: "text-emerald-600 dark:text-emerald-400"
										)}
									>
										{lossText}
									</span>
								</div>
							</div>
						)
					})
				) : (
					<>
						<div className="flex flex-col justify-between gap-2 p-3.5 rounded-2xl bg-card/95 border border-border/80 shadow-2xs">
							<div className="flex items-center justify-between">
								<span className="text-xs font-medium text-muted-foreground">平均 CPU</span>
								<span className="flex items-center justify-center size-7 rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400">
									<CpuIcon className="size-3.5" />
								</span>
							</div>
							<span className="text-xl font-semibold text-foreground tabular-nums leading-none">
								{fleetTelemetry.avgCpu.toFixed(1)}%
							</span>
						</div>
						<div className="flex flex-col justify-between gap-2 p-3.5 rounded-2xl bg-card/95 border border-border/80 shadow-2xs">
							<div className="flex items-center justify-between">
								<span className="text-xs font-medium text-muted-foreground">平均内存</span>
								<span className="flex items-center justify-center size-7 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
									<MemoryStickIcon className="size-3.5" />
								</span>
							</div>
							<span className="text-xl font-semibold text-foreground tabular-nums leading-none">
								{fleetTelemetry.avgMem.toFixed(1)}%
							</span>
						</div>
						<div className="flex flex-col justify-between gap-2 p-3.5 rounded-2xl bg-card/95 border border-border/80 shadow-2xs">
							<div className="flex items-center justify-between">
								<span className="text-xs font-medium text-muted-foreground">整体在线率</span>
								<span className="flex items-center justify-center size-7 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
									<TrendingUpIcon className="size-3.5" />
								</span>
							</div>
							<span className="text-xl font-semibold text-foreground tabular-nums leading-none">
								{overallUptime}
							</span>
						</div>
					</>
				)}
			</div>
		</div>
	)
})
