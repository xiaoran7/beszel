import { describe, expect, test } from "bun:test"
import {
	classifyCarrier,
	computeFleetTriNetSummary,
	computeMonitorMetrics,
	partitionSystemMonitors,
} from "../src/lib/carrier-utils"
import { inferTriNetAnchorGeo, resolveServerGeo } from "../src/lib/geo-locations"
import type { NetworkMonitorRecord } from "../src/types"

function makeMonitor(partial: Partial<NetworkMonitorRecord> & { id: string; system: string; target: string }): NetworkMonitorRecord {
	return {
		collectionId: "network_monitors",
		collectionName: "network_monitors",
		created: "2026-10-20",
		updated: "2026-12-06",
		protocol: "icmp",
		port: 0,
		interval: 60,
		enabled: true,
		res: 30_000,
		resMin1h: 25_000,
		resMax1h: 40_000,
		resAvg1h: 32_000,
		loss1h: 0,
		...partial,
	}
}

describe("carrier classification and 三网 partitioning", () => {
	test("classifies China Telecom, Unicom, Mobile and DNS probes accurately", () => {
		expect(classifyCarrier({ name: "上海电信", target: "198.51.100.1" })).toBe("telecom")
		expect(classifyCarrier({ name: "中国联通", target: "198.51.100.2" })).toBe("unicom")
		expect(classifyCarrier({ name: "中国移动", target: "198.51.100.3" })).toBe("mobile")
		expect(classifyCarrier({ name: "阿里 DNS", target: "203.0.113.53" })).toBe("other")
	})

	test("prefers primary non-DNS ICMP 三网 probes over DNS duplicates", () => {
		const monitors: NetworkMonitorRecord[] = [
			makeMonitor({ id: "ct-dns", system: "s1", name: "中国电信 DNS", target: "198.51.100.4", protocol: "tcp", port: 53 }),
			makeMonitor({ id: "ct-icmp", system: "s1", name: "上海电信", target: "198.51.100.1", protocol: "icmp" }),
			makeMonitor({ id: "cu-icmp", system: "s1", name: "中国联通", target: "198.51.100.2", protocol: "icmp" }),
			makeMonitor({ id: "cm-icmp", system: "s1", name: "中国移动", target: "198.51.100.3", protocol: "icmp" }),
			makeMonitor({ id: "ali-dns", system: "s1", name: "阿里 DNS", target: "203.0.113.53", protocol: "icmp" }),
		]
		const shared = new Map([
			["198.51.100.1", 6],
			["198.51.100.2", 6],
			["198.51.100.3", 6],
			["198.51.100.4", 1],
			["203.0.113.53", 1],
		])
		const { primaryTriNet, secondaryProbes } = partitionSystemMonitors(monitors, shared)
		expect(primaryTriNet.map((s) => `${s.carrier}:${s.monitor.id}`)).toEqual([
			"telecom:ct-icmp",
			"unicom:cu-icmp",
			"mobile:cm-icmp",
		])
		expect(secondaryProbes.map((m) => m.id)).toContain("ali-dns")
		expect(secondaryProbes.map((m) => m.id)).toContain("ct-dns")
	})

	test("computes RFC-style jitter and weighted packet loss from series points", () => {
		const mon = makeMonitor({ id: "m1", system: "s1", name: "上海电信", target: "198.51.100.1", res: 170_000 })
		const metrics = computeMonitorMetrics(mon, [
			{ ts: 1000, avgMs: 160, minMs: 158, maxMs: 162, lossPct: 0, total: 2, success: 2 },
			{ ts: 2000, avgMs: 170, minMs: 168, maxMs: 172, lossPct: 0, total: 2, success: 2 },
			{ ts: 3000, avgMs: 164, minMs: 160, maxMs: 166, lossPct: 50, total: 2, success: 1 },
		])
		expect(metrics.currentMs).toBe(170)
		expect(metrics.jitterMs).toBeCloseTo(8, 5) // (|170-160| + |164-170|) / 2 = 8
		expect(metrics.lossPct).toBeCloseTo(16.7, 1) // 1 lost / 6 total = 16.7%
		expect(metrics.minMs).toBe(158)
		expect(metrics.maxMs).toBe(172)
	})

	test("aggregates fleet 三网 averages across online systems only", () => {
		const monitors = [
			makeMonitor({ id: "1", system: "onlineA", name: "上海电信", target: "198.51.100.1", res: 30_000, loss1h: 0 }),
			makeMonitor({ id: "2", system: "onlineB", name: "上海电信", target: "198.51.100.1", res: 170_000, loss1h: 4 }),
			makeMonitor({ id: "3", system: "offlineC", name: "上海电信", target: "198.51.100.1", res: 500_000, loss1h: 50 }),
		]
		const summary = computeFleetTriNetSummary(monitors, new Set(["onlineA", "onlineB"]))
		expect(summary.telecom.nodeCount).toBe(2)
		expect(summary.telecom.avgMs).toBeCloseTo(100, 5)
		expect(summary.telecom.lossPct).toBeCloseTo(2, 5)
		expect(summary.telecom.bestSystemId).toBe("onlineA")
	})
})

describe("geographic resolution for 3D globe", () => {
	test("resolves Chinese and English city names plus low-latency local router inference", () => {
		expect(resolveServerGeo({ id: "a", name: "CN-Changsha (湖南长沙节点)", host: "198.51.100.10" }).city).toBe("Changsha")
		expect(resolveServerGeo({ id: "b", name: "US-West-Node (美西节点)", host: "203.0.113.20" }).city).toBe("Los Angeles")
		expect(resolveServerGeo({ id: "c", name: "Huawei-BJ (华为云国内)", host: "192.0.2.30" }).city).toBe("Beijing")

		const routerMonitors = [
			makeMonitor({ id: "r1", system: "r", name: "上海联通", target: "198.51.100.2", res: 5900 }),
		]
		const routerGeo = resolveServerGeo({ id: "r", name: "Router-Edge", host: "192.0.2.40" }, routerMonitors)
		expect(routerGeo.code).toBe("CN")
		expect(routerGeo.city).toBe("Shanghai")
		expect(routerGeo.inferred).toBe(true)
	})

	test("respects user manual geo override and infers 三网 probe anchor", () => {
		const geo = resolveServerGeo({ id: "r", name: "Router-Edge" }, undefined, { r: "cn-hangzhou" })
		expect(geo.city).toBe("Hangzhou")

		const anchor = inferTriNetAnchorGeo([
			makeMonitor({ id: "1", system: "s1", name: "上海电信", target: "198.51.100.1" }),
			makeMonitor({ id: "2", system: "s2", name: "中国联通", target: "198.51.100.2" }),
		])
		expect(anchor.code).toBe("CN")
		expect(anchor.city).toBe("Shanghai")
	})
})
