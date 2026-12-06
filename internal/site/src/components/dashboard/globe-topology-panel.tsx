import { memo, useCallback, useMemo, useState } from "react"
import { getPagePath } from "@nanostores/router"
import {
	ChevronDownIcon,
	ChevronUpIcon,
	CompassIcon,
	ExternalLinkIcon,
	GlobeIcon,
	MapPinIcon,
	PauseIcon,
	PlayIcon,
} from "lucide-react"
import {
	CARRIER_META,
	TRI_NET_ORDER,
	computeMonitorMetrics,
	formatLatencyMs,
	partitionSystemMonitors,
	worstQualityLevel,
	type MonitorSeriesPoint,
	type TriNetCarrierId,
} from "@/lib/carrier-utils"
import { GEO_PRESETS, type GeoLocation } from "@/lib/geo-locations"
import type { QualityLevel } from "@/lib/probe-quality"
import { deriveSystemCardStats, type RealtimeSystemMetrics } from "@/lib/system-card-stats"
import { cn } from "@/lib/utils"
import type { NetworkMonitorRecord, SystemDetailsRecord, SystemRecord } from "@/types"
import { $router, navigate } from "../router"
import { ServerGlobeCanvas, type GlobeNodeMarker } from "./server-globe-canvas"

interface GlobeTopologyPanelProps {
	systems: SystemRecord[]
	monitorsBySystem: Record<string, NetworkMonitorRecord[]>
	sharedTargetCounts: Map<string, number>
	seriesByMonitor: Record<string, MonitorSeriesPoint[]>
	realtimeMetrics: Record<string, RealtimeSystemMetrics>
	systemDetails: Record<string, SystemDetailsRecord>
	geoBySystem: Record<string, GeoLocation>
	geoOverrides: Record<string, string>
	onChangeGeoOverride: (systemId: string, presetId: string | null) => void
	anchor: GeoLocation
	collapsed: boolean
	onToggleCollapsed: () => void
}

const CAMERA_PRESETS = [
	{ id: "pacific", label: "跨太平洋", lat: 28, lng: 162 },
	{ id: "cn", label: "中国 / 亚太", lat: 30, lng: 114 },
	{ id: "us", label: "北美", lat: 38, lng: -98 },
	{ id: "eu", label: "欧洲", lat: 49, lng: 10 },
] as const

function shortenServerName(name: string): string {
	const cleaned = name.replace(/\s*[（(].*?[)）]\s*/g, "").trim()
	return cleaned.length > 14 ? `${cleaned.slice(0, 13)}…` : cleaned || name
}

export const GlobeTopologyPanel = memo(function GlobeTopologyPanel({
	systems,
	monitorsBySystem,
	sharedTargetCounts,
	seriesByMonitor,
	realtimeMetrics,
	systemDetails,
	geoBySystem,
	geoOverrides,
	onChangeGeoOverride,
	anchor,
	collapsed,
	onToggleCollapsed,
}: GlobeTopologyPanelProps) {
	const [autoRotate, setAutoRotate] = useState(true)
	const [selectedId, setSelectedId] = useState<string | null>(null)
	const [hoveredId, setHoveredId] = useState<string | null>(null)
	const [focusTarget, setFocusTarget] = useState<{ lat: number; lng: number; seq: number } | null>(null)

	// Build enriched per-system view models for the globe and right-hand node inspector
	const enrichedNodes = useMemo(() => {
		return systems.map((system) => {
			const geo = geoBySystem[system.id] ?? {
				code: "NODE",
				city: "Global",
				country: "Unknown",
				lat: 30,
				lng: 114,
				regionGroup: "other" as const,
			}
			const realtime = realtimeMetrics[system.id]
			const cardStats = deriveSystemCardStats(system, realtime, systemDetails[system.id])
			const { primaryTriNet } = partitionSystemMonitors(monitorsBySystem[system.id], sharedTargetCounts)

			const carrierReadings: Partial<
				Record<TriNetCarrierId, { ms: number | null; lossPct: number; level: QualityLevel }>
			> = {}
			let sumMs = 0
			let countMs = 0
			let maxLoss = 0
			let hasProbes = false
			let worstLevel: QualityLevel = "idle"

			for (const slot of primaryTriNet) {
				hasProbes = true
				const m = computeMonitorMetrics(
					slot.monitor,
					seriesByMonitor[slot.monitor.id],
					cardStats.isOnline ? realtime?.Monitors?.[slot.monitor.id] : undefined
				)
				carrierReadings[slot.carrier] = { ms: m.currentMs ?? m.avgMs, lossPct: m.lossPct, level: m.overallLevel }
				const msVal = m.currentMs ?? m.avgMs
				if (msVal !== null) {
					sumMs += msVal
					countMs += 1
				}
				if (m.lossPct > maxLoss) maxLoss = m.lossPct
				worstLevel = worstQualityLevel(worstLevel, m.overallLevel)
			}

			const marker: GlobeNodeMarker = {
				id: system.id,
				name: system.name,
				shortName: shortenServerName(system.name),
				city: geo.city,
				code: geo.code,
				lat: geo.lat,
				lng: geo.lng,
				isOnline: cardStats.isOnline,
				quality: hasProbes ? worstLevel : cardStats.isOnline ? "good" : "bad",
				avgTriNetMs: countMs > 0 ? sumMs / countMs : null,
				lossPct: hasProbes ? maxLoss : null,
			}

			return {
				system,
				geo,
				cardStats,
				carrierReadings,
				marker,
			}
		})
	}, [systems, geoBySystem, realtimeMetrics, systemDetails, monitorsBySystem, sharedTargetCounts, seriesByMonitor])

	const markers = useMemo(() => enrichedNodes.map((n) => n.marker), [enrichedNodes])

	const activeNode = useMemo(() => {
		const targetId = hoveredId ?? selectedId
		if (targetId) {
			const match = enrichedNodes.find((n) => n.system.id === targetId)
			if (match) return match
		}
		return enrichedNodes[0] ?? null
	}, [enrichedNodes, hoveredId, selectedId])

	const handleSelectNode = useCallback(
		(id: string) => {
			setSelectedId(id)
			const found = enrichedNodes.find((n) => n.system.id === id)
			if (found) {
				setFocusTarget({ lat: found.geo.lat, lng: found.geo.lng, seq: Date.now() })
			}
		},
		[enrichedNodes]
	)

	const handlePresetClick = (lat: number, lng: number) => {
		setFocusTarget({ lat, lng, seq: Date.now() })
	}

	const uniqueRegionsCount = useMemo(() => {
		const set = new Set(enrichedNodes.map((n) => `${n.geo.code}:${n.geo.city}`))
		return set.size
	}, [enrichedNodes])

	if (systems.length === 0) return null

	return (
		<section
			aria-label="Global Server Topology Globe"
			className="2xl:max-w-[calc(75%-4.5px)] rounded-3xl bg-card/95 dark:bg-card/95 border border-border/80 shadow-xs overflow-hidden transition-all"
		>
			{/* Panel Header Bar */}
			<div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-border/60">
				<div className="flex items-center gap-2.5 min-w-0">
					<div className="flex items-center justify-center size-8 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20 shrink-0">
						<GlobeIcon className="size-4" />
					</div>
					<div className="flex flex-col min-w-0">
						<div className="flex items-center gap-2 flex-wrap">
							<h2 className="text-[15px] font-semibold tracking-tight text-foreground leading-tight">
								全球节点拓扑与三网分布
							</h2>
							<span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-secondary text-muted-foreground tabular-nums">
								{systems.length} 节点 · {uniqueRegionsCount} 区域
							</span>
						</div>
						<p className="text-[11px] text-muted-foreground truncate mt-0.5">
							拖拽旋转地球查看节点分布，弧线实时映射各节点至 {anchor.city} 三网观测锚点质量
						</p>
					</div>
				</div>

				{/* Camera Presets & Controls */}
				<div className="flex items-center gap-1.5 flex-wrap">
					{!collapsed && (
						<>
							<div className="hidden sm:flex items-center p-0.5 rounded-xl bg-secondary/70 border border-border/60">
								{CAMERA_PRESETS.map((preset) => (
									<button
										key={preset.id}
										type="button"
										onClick={() => handlePresetClick(preset.lat, preset.lng)}
										className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-card/90 transition-colors"
									>
										{preset.label}
									</button>
								))}
							</div>
							<button
								type="button"
								onClick={() => setAutoRotate((v) => !v)}
								title={autoRotate ? "暂停自转" : "开启自转"}
								className="inline-flex items-center justify-center size-8 rounded-xl bg-secondary/70 border border-border/60 text-muted-foreground hover:text-foreground transition-colors"
							>
								{autoRotate ? <PauseIcon className="size-3.5" /> : <PlayIcon className="size-3.5" />}
							</button>
						</>
					)}
					<button
						type="button"
						onClick={onToggleCollapsed}
						className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xl bg-secondary/70 border border-border/60 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
					>
						<span>{collapsed ? "展开地球仪" : "收起"}</span>
						{collapsed ? <ChevronDownIcon className="size-3.5" /> : <ChevronUpIcon className="size-3.5" />}
					</button>
				</div>
			</div>

			{/* Collapsible Globe + Node Inspector */}
			{!collapsed && (
				<div className="grid grid-cols-1 lg:grid-cols-12">
					{/* Left: 3D Interactive Canvas Globe */}
					<div className="relative lg:col-span-7 flex flex-col justify-center bg-gradient-to-b from-sky-50/40 via-transparent to-sky-50/20 dark:from-sky-950/20 dark:via-transparent dark:to-slate-950/30 border-b lg:border-b-0 lg:border-r border-border/60 p-2 sm:p-3">
						<ServerGlobeCanvas
							nodes={markers}
							anchor={anchor}
							selectedId={selectedId}
							hoveredId={hoveredId}
							focusTarget={focusTarget}
							autoRotate={autoRotate}
							onSelectNode={handleSelectNode}
							onHoverNode={setHoveredId}
						/>

						{/* Bottom Legend Strip */}
						<div className="flex items-center justify-between gap-2 px-3 pb-1 text-[10px] text-muted-foreground">
							<div className="flex items-center gap-3 flex-wrap">
								<span className="inline-flex items-center gap-1">
									<span className="size-2 rounded-full bg-emerald-500" />
									优质 (&lt;100ms)
								</span>
								<span className="inline-flex items-center gap-1">
									<span className="size-2 rounded-full bg-amber-500" />
									波动 / 轻丢包
								</span>
								<span className="inline-flex items-center gap-1">
									<span className="size-2 rounded-full bg-rose-500" />
									高延迟 / 离线
								</span>
							</div>
							<span className="hidden sm:inline-flex items-center gap-1 text-muted-foreground/80">
								<CompassIcon className="size-3" />
								拖拽旋转 · 点击定位
							</span>
						</div>
					</div>

					{/* Right: Node Spotlight & Fleet Locator List */}
					<div className="lg:col-span-5 flex flex-col justify-between p-4 gap-3.5 min-w-0">
						{/* Active Node Spotlight Card */}
						{activeNode && (
							<div className="rounded-2xl bg-secondary/45 dark:bg-slate-900/55 border border-border/70 p-3.5 flex flex-col gap-2.5">
								<div className="flex items-start justify-between gap-2">
									<div className="min-w-0">
										<div className="flex items-center gap-1.5">
											<span
												className={cn(
													"size-2 rounded-full shrink-0",
													activeNode.cardStats.isOnline ? "bg-emerald-500" : "bg-rose-500"
												)}
											/>
											<h3 className="text-[14px] font-semibold text-foreground truncate">
												{activeNode.system.name}
											</h3>
										</div>
										<div className="flex items-center gap-1.5 text-[11px] text-muted-foreground mt-1">
											<MapPinIcon className="size-3 text-sky-500 shrink-0" />
											<span>
												{activeNode.geo.code} · {activeNode.geo.city}
											</span>
											<span className="text-muted-foreground/50">·</span>
											<span className="tabular-nums">
												{activeNode.geo.lat.toFixed(1)}°, {activeNode.geo.lng.toFixed(1)}°
											</span>
										</div>
									</div>

									<button
										type="button"
										onClick={() => navigate(getPagePath($router, "system", { id: activeNode.system.id }))}
										className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-medium bg-sky-500/10 text-sky-600 dark:text-sky-400 hover:bg-sky-500/20 transition-colors shrink-0"
									>
										<span>详情</span>
										<ExternalLinkIcon className="size-3" />
									</button>
								</div>

								{/* Live TriNet Pills */}
								<div className="grid grid-cols-3 gap-1.5">
									{TRI_NET_ORDER.map((carrier) => {
										const meta = CARRIER_META[carrier]
										const reading = activeNode.carrierReadings[carrier]
										return (
											<div
												key={carrier}
												className="rounded-xl bg-card/90 border border-border/60 px-2 py-1.5 flex flex-col gap-0.5"
											>
												<div className="flex items-center justify-between gap-1">
													<span className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
														<span className={cn("size-1.5 rounded-full", meta.dotClass)} />
														{meta.label}
													</span>
													<span className="text-[10px] text-muted-foreground/80 tabular-nums">
														{reading ? `${reading.lossPct}%` : "—"}
													</span>
												</div>
												<span className="text-xs font-semibold text-foreground tabular-nums">
													{reading ? formatLatencyMs(reading.ms) : "—"}
												</span>
											</div>
										)
									})}
								</div>

								{/* Quick Pin City Calibration */}
								<div className="flex items-center justify-between gap-2 pt-1 border-t border-border/50 text-[11px]">
									<span className="text-muted-foreground shrink-0">坐标定位</span>
									<select
										aria-label="校准当前节点地球仪位置"
										value={geoOverrides[activeNode.system.id] ?? ""}
										onChange={(e) => onChangeGeoOverride(activeNode.system.id, e.target.value || null)}
										className="h-7 max-w-[195px] rounded-lg bg-card border border-border/80 px-2 text-[11px] text-foreground focus:outline-none focus:border-sky-500"
									>
										<option value="">自动识别 ({activeNode.geo.city})</option>
										{GEO_PRESETS.map((p) => (
											<option key={p.id} value={p.id}>
												{p.label}
											</option>
										))}
									</select>
								</div>
							</div>
						)}

						{/* Clickable Node Fleet List */}
						<div className="flex flex-col gap-1 max-h-[214px] overflow-y-auto pr-1">
							{enrichedNodes.map(({ system, geo, cardStats, carrierReadings }) => {
								const isActive = activeNode?.system.id === system.id
								return (
									<button
										key={system.id}
										type="button"
										onClick={() => handleSelectNode(system.id)}
										onMouseEnter={() => setHoveredId(system.id)}
										onMouseLeave={() => setHoveredId(null)}
										className={cn(
											"w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-left transition-colors border",
											isActive
												? "bg-sky-500/10 border-sky-500/30 text-foreground"
												: "bg-transparent border-transparent hover:bg-secondary/60 text-foreground"
										)}
									>
										<div className="flex items-center gap-2 min-w-0">
											<span
												className={cn(
													"size-1.5 rounded-full shrink-0",
													cardStats.isOnline ? "bg-emerald-500" : "bg-rose-500"
												)}
											/>
											<span className="text-xs font-medium truncate">{system.name}</span>
											<span className="text-[10px] px-1.5 py-0.5 rounded-md bg-secondary/90 text-muted-foreground shrink-0">
												{geo.code} · {geo.city}
											</span>
										</div>

										<div className="flex items-center gap-1.5 text-[10px] tabular-nums shrink-0">
											{TRI_NET_ORDER.map((carrier) => {
												const r = carrierReadings[carrier]
												return (
													<span
														key={carrier}
														title={`${CARRIER_META[carrier].label} 延迟`}
														className="inline-flex items-center gap-0.5 text-muted-foreground"
													>
														<span className={cn("size-1.5 rounded-full", CARRIER_META[carrier].dotClass)} />
														<span className="font-medium text-foreground/90">
															{r?.ms ? `${Math.round(r.ms)}` : "—"}
														</span>
													</span>
												)
											})}
										</div>
									</button>
								)
							})}
						</div>
					</div>
				</div>
			)}
		</section>
	)
})
