import { memo, useState, useMemo, useEffect, useCallback } from "react"
import { useStore } from "@nanostores/react"
import { LayoutGridIcon, LayoutListIcon, LayoutTemplateIcon, PlusIcon, ServerIcon } from "lucide-react"
import { $systems, $upSystems, $downSystems } from "@/lib/stores"
import { SystemStatus } from "@/lib/enums"
import type { NetworkMonitorRecord } from "@/types"
import * as systemsManager from "@/lib/systemsManager"
import { useNetworkMonitors } from "@/lib/use-network-monitors"
import {
	PROBE_WINDOW_CONFIG,
	useDashboardMonitorStats,
	type DashboardProbeWindow,
} from "@/lib/use-dashboard-monitor-stats"
import { useRealtimeSystems } from "@/lib/use-realtime-systems"
import { useSystemDetails } from "@/lib/use-system-details"
import {
	REGION_GROUP_LABELS,
	inferTriNetAnchorGeo,
	loadGeoOverrides,
	resolveServerGeo,
	saveGeoOverride,
	type GeoLocation,
	type RegionGroup,
} from "@/lib/geo-locations"
import { cn } from "@/lib/utils"
import { DashboardMetricsHeader } from "../dashboard/dashboard-metrics-header"
import { GlobeTopologyPanel } from "../dashboard/globe-topology-panel"
import { DenseServerCard } from "../dashboard/dense-server-card"
import { ServerGridCard } from "../dashboard/server-grid-card"
import { AddServerCard } from "../dashboard/add-server-card"
import { RecentAlertsBar } from "../dashboard/recent-alerts-bar"
import { AronaCompanionPanel } from "../dashboard/arona-companion-panel"
import { AronaCoverCard } from "../dashboard/arona-cover-card"
import SystemsTable from "../systems-table/systems-table"
import { AddSystemDialog } from "../add-system"
import { ActiveAlerts } from "../active-alerts"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"

const VIEW_MODES = ["dense", "grid", "table"] as const
type ViewMode = (typeof VIEW_MODES)[number]
const PROBE_WINDOWS: readonly DashboardProbeWindow[] = ["1h", "6h", "24h"]
const GLOBE_COLLAPSED_KEY = "beszel-globe-collapsed-v1"

function isViewMode(value: string | null): value is ViewMode {
	return value !== null && (VIEW_MODES as readonly string[]).includes(value)
}

export default memo(function Home() {
	const realSystems = useStore($systems)
	const upSystems = useStore($upSystems)
	const downSystems = useStore($downSystems)

	const [viewMode, setViewMode] = useState<ViewMode>(() => {
		try {
			const stored = localStorage.getItem("beszel-dashboard-view-mode")
			return isViewMode(stored) ? stored : "dense"
		} catch {
			return "dense"
		}
	})
	const [sortBy, setSortBy] = useState<"name" | "status" | "cpu" | "memory">("name")
	const [regionFilter, setRegionFilter] = useState<RegionGroup | "all">("all")
	const [probeWindow, setProbeWindow] = useState<DashboardProbeWindow>("1h")
	const [globeCollapsed, setGlobeCollapsed] = useState(() => {
		try {
			return localStorage.getItem(GLOBE_COLLAPSED_KEY) === "1"
		} catch {
			return false
		}
	})
	const [geoOverrides, setGeoOverrides] = useState<Record<string, string>>(() => loadGeoOverrides())
	const [addDialogOpen, setAddDialogOpen] = useState(false)

	// Load monitors for header 三网 KPI, 3D globe, and card sparklines
	const { monitors } = useNetworkMonitors({ enabled: true })
	const { seriesByMonitor, isLoading: isSeriesLoading } = useDashboardMonitorStats({
		enabled: viewMode !== "table" || !globeCollapsed,
		window: probeWindow,
	})

	const handleViewModeChange = (mode: ViewMode) => {
		setViewMode(mode)
		try {
			localStorage.setItem("beszel-dashboard-view-mode", mode)
		} catch {}
	}

	const handleToggleGlobe = useCallback(() => {
		setGlobeCollapsed((prev) => {
			const next = !prev
			try {
				localStorage.setItem(GLOBE_COLLAPSED_KEY, next ? "1" : "0")
			} catch {}
			return next
		})
	}, [])

	const handleGeoOverrideChange = useCallback((systemId: string, presetId: string | null) => {
		setGeoOverrides(saveGeoOverride(systemId, presetId))
	}, [])

	useEffect(() => {
		document.title = "Dashboard / Beszel"
		const interval = setInterval(() => {
			systemsManager.refresh()
		}, 15000)
		return () => clearInterval(interval)
	}, [])

	// Group enabled monitors per system and count cross-node target sharing
	const { monitorsBySystem, sharedTargetCounts } = useMemo(() => {
		const grouped: Record<string, NetworkMonitorRecord[]> = {}
		const probesByTarget = new Map<string, Set<string>>()
		for (const monitor of monitors) {
			if (!monitor.enabled) continue
			const list = grouped[monitor.system]
			if (list) list.push(monitor)
			else grouped[monitor.system] = [monitor]

			const systemsSet = probesByTarget.get(monitor.target)
			if (systemsSet) systemsSet.add(monitor.system)
			else probesByTarget.set(monitor.target, new Set([monitor.system]))
		}
		const shared = new Map<string, number>()
		for (const [target, set] of probesByTarget) {
			shared.set(target, set.size)
		}
		return { monitorsBySystem: grouped, sharedTargetCounts: shared }
	}, [monitors])

	// Resolve geographic location + coordinates for every system
	const geoBySystem = useMemo(() => {
		const map: Record<string, GeoLocation> = {}
		for (const sys of realSystems) {
			map[sys.id] = resolveServerGeo(sys, monitorsBySystem[sys.id], geoOverrides)
		}
		return map
	}, [realSystems, monitorsBySystem, geoOverrides])

	const anchorGeo = useMemo(() => inferTriNetAnchorGeo(monitors), [monitors])

	// Region counts for filter pills
	const regionCounts = useMemo(() => {
		const counts: Partial<Record<RegionGroup, number>> = {}
		for (const sys of realSystems) {
			const group = geoBySystem[sys.id]?.regionGroup ?? "other"
			counts[group] = (counts[group] ?? 0) + 1
		}
		return counts
	}, [realSystems, geoBySystem])

	const availableRegions = useMemo(() => {
		const ordered: (RegionGroup | "all")[] = ["all"]
		for (const g of ["cn", "us", "ap", "eu", "other"] as RegionGroup[]) {
			if ((regionCounts[g] ?? 0) > 0) ordered.push(g)
		}
		return ordered
	}, [regionCounts])

	// Sorted + region-filtered systems
	const displaySystems = useMemo(() => {
		const filtered =
			regionFilter === "all"
				? [...realSystems]
				: realSystems.filter((sys) => (geoBySystem[sys.id]?.regionGroup ?? "other") === regionFilter)

		if (sortBy === "name") {
			filtered.sort((a, b) => a.name.localeCompare(b.name))
		} else if (sortBy === "status") {
			filtered.sort((a, b) => Number(b.status === SystemStatus.Up) - Number(a.status === SystemStatus.Up))
		} else if (sortBy === "cpu") {
			filtered.sort((a, b) => (b.info?.cpu ?? 0) - (a.info?.cpu ?? 0))
		} else if (sortBy === "memory") {
			filtered.sort((a, b) => (b.info?.mp ?? 0) - (a.info?.mp ?? 0))
		}
		return filtered
	}, [realSystems, geoBySystem, regionFilter, sortBy])

	const upCount = Object.keys(upSystems).length
	const downCount = Object.keys(downSystems).length

	const allSystemIds = useMemo(() => realSystems.map((s) => s.id), [realSystems])
	const { metrics: realtimeMetrics } = useRealtimeSystems({ enabled: viewMode !== "table" || !globeCollapsed })
	const systemDetails = useSystemDetails(allSystemIds)

	return (
		<div className="relative w-full min-h-[calc(100vh-4rem)] pb-12">
			{/* Integrated Ambient Kivotos Panorama */}
			<AronaCompanionPanel />

			{/* Main Interactive Content Workspace */}
			<div className="relative z-10 w-full p-4 md:p-6 lg:p-7 flex flex-col gap-5">
				{/* 1. Greeting & 6-KPI Fleet + 三网 Summary Strip */}
				<DashboardMetricsHeader
					systems={realSystems}
					upCount={upCount}
					downCount={downCount}
					monitors={monitors}
					realtimeMetrics={realtimeMetrics}
					systemDetails={systemDetails}
				/>

				{/* Active Alerts Banner if any */}
				<ActiveAlerts className="2xl:max-w-[calc(75%-4.5px)]" />

				{/* 2. Interactive 3D Server Topology Globe & 三网 Flight Arcs */}
				<GlobeTopologyPanel
					systems={realSystems}
					monitorsBySystem={monitorsBySystem}
					sharedTargetCounts={sharedTargetCounts}
					seriesByMonitor={seriesByMonitor}
					realtimeMetrics={realtimeMetrics}
					systemDetails={systemDetails}
					geoBySystem={geoBySystem}
					geoOverrides={geoOverrides}
					onChangeGeoOverride={handleGeoOverrideChange}
					anchor={anchorGeo}
					collapsed={globeCollapsed}
					onToggleCollapsed={handleToggleGlobe}
				/>

				{/* 3. Server Overview Toolbar: Region Filters, 三网 Window, Sort & View Switcher */}
				<div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
					<div className="flex flex-col sm:flex-row sm:items-center gap-3">
						<div>
							<h2 className="text-lg font-semibold tracking-tight text-foreground font-sans">节点监控矩阵</h2>
							<p className="text-xs text-muted-foreground font-normal mt-0.5">
								实时负载遥测与三网延迟波动曲线
							</p>
						</div>

						{/* Region Filter Pills */}
						{availableRegions.length > 2 && (
							<div className="flex items-center gap-1 flex-wrap">
								{availableRegions.map((group) => {
									const count = group === "all" ? realSystems.length : (regionCounts[group] ?? 0)
									const active = regionFilter === group
									return (
										<button
											key={group}
											type="button"
											onClick={() => setRegionFilter(group)}
											className={cn(
												"inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium transition-colors border",
												active
													? "bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/35 shadow-2xs"
													: "bg-card/85 text-muted-foreground border-border/70 hover:text-foreground hover:bg-card"
											)}
										>
											<span>{REGION_GROUP_LABELS[group]}</span>
											<span className="text-[10.5px] opacity-75 tabular-nums">{count}</span>
										</button>
									)
								})}
							</div>
						)}
					</div>

					<div className="flex items-center gap-2 flex-wrap self-start lg:self-auto">
						{/* 三网 History Window Toggle (1H / 6H / 24H) */}
						{viewMode === "dense" && (
							<div
								className="flex items-center p-0.5 rounded-xl bg-secondary/60 border border-border/70"
								role="group"
								aria-label="三网历史时间范围"
							>
								{PROBE_WINDOWS.map((win) => (
									<button
										key={win}
										type="button"
										onClick={() => setProbeWindow(win)}
										className={cn(
											"px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all tabular-nums",
											probeWindow === win
												? "bg-card text-sky-600 dark:text-sky-400 shadow-2xs"
												: "text-muted-foreground hover:text-foreground"
										)}
									>
										{PROBE_WINDOW_CONFIG[win].label}
									</button>
								))}
							</div>
						)}

						{/* Sort Dropdown */}
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<Button
									variant="outline"
									size="sm"
									className="h-8 px-3 rounded-xl text-xs font-medium bg-card border-border/80 flex items-center gap-1.5"
								>
									<span className="text-muted-foreground">排序</span>
									<span className="font-semibold text-foreground">
										{sortBy === "name"
											? "名称 (A → Z)"
											: sortBy === "status"
												? "在线状态"
												: sortBy === "cpu"
													? "CPU 占用"
													: "内存占用"}
									</span>
								</Button>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end" className="w-44 rounded-xl">
								<DropdownMenuItem onClick={() => setSortBy("name")} className="text-xs py-2">
									名称 (A → Z)
								</DropdownMenuItem>
								<DropdownMenuItem onClick={() => setSortBy("status")} className="text-xs py-2">
									在线状态优先
								</DropdownMenuItem>
								<DropdownMenuItem onClick={() => setSortBy("cpu")} className="text-xs py-2">
									CPU 占用从高到低
								</DropdownMenuItem>
								<DropdownMenuItem onClick={() => setSortBy("memory")} className="text-xs py-2">
									内存占用从高到低
								</DropdownMenuItem>
							</DropdownMenuContent>
						</DropdownMenu>

						{/* 3-Mode View Switcher */}
						<div className="flex items-center p-0.5 rounded-xl bg-secondary/60 border border-border/70">
							<button
								type="button"
								onClick={() => handleViewModeChange("dense")}
								className={cn(
									"p-1.5 rounded-lg text-xs transition-all",
									viewMode === "dense"
										? "bg-card text-sky-600 dark:text-sky-400 font-bold shadow-2xs"
										: "text-muted-foreground hover:text-foreground"
								)}
								title="Matrix View (Aozora High-Density Matrix)"
							>
								<LayoutTemplateIcon className="size-4" />
							</button>
							<button
								type="button"
								onClick={() => handleViewModeChange("grid")}
								className={cn(
									"p-1.5 rounded-lg text-xs transition-all",
									viewMode === "grid"
										? "bg-card text-sky-600 dark:text-sky-400 font-bold shadow-2xs"
										: "text-muted-foreground hover:text-foreground"
								)}
								title="Gauge View (Classic Radial Gauges)"
							>
								<LayoutGridIcon className="size-4" />
							</button>
							<button
								type="button"
								onClick={() => handleViewModeChange("table")}
								className={cn(
									"p-1.5 rounded-lg text-xs transition-all",
									viewMode === "table"
										? "bg-card text-sky-600 dark:text-sky-400 font-bold shadow-2xs"
										: "text-muted-foreground hover:text-foreground"
								)}
								title="Table View (Compact Table)"
							>
								<LayoutListIcon className="size-4" />
							</button>
						</div>
					</div>
				</div>

				{/* 4. Server List (Dense Matrix, Classic Grid, or Table) */}
				{viewMode === "dense" ? (
					displaySystems.length > 0 ? (
						<div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4 xl:gap-4.5">
							{globeCollapsed && <AronaCoverCard />}
							{displaySystems.map((system) => (
								<DenseServerCard
									key={system.id}
									system={system}
									monitors={monitorsBySystem[system.id]}
									sharedTargetCounts={sharedTargetCounts}
									seriesByMonitor={seriesByMonitor}
									probeWindow={probeWindow}
									isSeriesLoading={isSeriesLoading}
									realtime={realtimeMetrics[system.id]}
									details={systemDetails[system.id]}
									geo={geoBySystem[system.id]}
								/>
							))}
							<AddServerCard />
						</div>
					) : (
						<div className="flex flex-col items-center justify-center p-12 text-center rounded-3xl bg-card border border-border/80 shadow-2xs">
							<div className="size-14 rounded-2xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center mb-4">
								<ServerIcon className="size-7" />
							</div>
							<h3 className="text-lg font-semibold text-foreground">
								{realSystems.length > 0 ? "该区域暂无匹配节点" : "尚未接入监控节点"}
							</h3>
							<p className="text-xs text-muted-foreground mt-1 max-w-sm">
								{realSystems.length > 0
									? "请切换其他区域筛选查看全部节点。"
									: "在目标服务器上安装 Beszel Agent，即可在控制台实时查看负载与三网质量。"}
							</p>
							{realSystems.length > 0 ? (
								<Button onClick={() => setRegionFilter("all")} className="mt-4 rounded-xl px-4">
									查看全部节点
								</Button>
							) : (
								<>
									<Button
										onClick={() => setAddDialogOpen(true)}
										className="mt-5 rounded-2xl gap-2 bg-primary text-primary-foreground font-semibold px-5"
									>
										<PlusIcon className="size-4" />
										<span>Add First Server</span>
									</Button>
									<AddSystemDialog open={addDialogOpen} setOpen={setAddDialogOpen} />
								</>
							)}
						</div>
					)
				) : viewMode === "grid" ? (
					displaySystems.length > 0 ? (
						<div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4 xl:gap-4.5">
							{globeCollapsed && <AronaCoverCard />}
							{displaySystems.map((system) => (
								<ServerGridCard
									key={system.id}
									system={system}
									realtime={realtimeMetrics[system.id]}
									details={systemDetails[system.id]}
								/>
							))}
							<AddServerCard />
						</div>
					) : (
						<div className="flex flex-col items-center justify-center p-12 text-center rounded-3xl bg-card border border-border/80 shadow-2xs">
							<div className="size-14 rounded-2xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center mb-4">
								<ServerIcon className="size-7" />
							</div>
							<h3 className="text-lg font-semibold text-foreground">No servers connected yet</h3>
							<Button
								onClick={() => setAddDialogOpen(true)}
								className="mt-5 rounded-2xl gap-2 bg-primary text-primary-foreground font-semibold px-5"
							>
								<PlusIcon className="size-4" />
								<span>Add First Server</span>
							</Button>
							<AddSystemDialog open={addDialogOpen} setOpen={setAddDialogOpen} />
						</div>
					)
				) : (
					<div className="bg-card rounded-2xl border border-border/80 p-2">
						<SystemsTable />
					</div>
				)}

				{/* 5. Bottom Recent Alerts Bar */}
				{displaySystems.length > 0 && <RecentAlertsBar />}
			</div>
		</div>
	)
})
