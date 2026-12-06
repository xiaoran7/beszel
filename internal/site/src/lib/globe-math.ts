import { WORLD_LAND_DOTS, WORLD_LAND_POLYGONS } from "@/lib/world-land-data"
import type { QualityLevel } from "@/lib/probe-quality"

export interface GlobeNodeMarker {
	id: string
	name: string
	shortName: string
	city: string
	code: string
	lat: number
	lng: number
	isOnline: boolean
	quality: QualityLevel
	avgTriNetMs: number | null
	lossPct: number | null
}

export interface Vec3 {
	x: number
	y: number
	z: number
}

export const DEG2RAD = Math.PI / 180

export function latLngToUnit(latDeg: number, lngDeg: number): Vec3 {
	const lat = latDeg * DEG2RAD
	const lng = lngDeg * DEG2RAD
	const cosLat = Math.cos(lat)
	return {
		x: cosLat * Math.sin(lng),
		y: Math.sin(lat),
		z: cosLat * Math.cos(lng),
	}
}

/** Rotate world unit vector into orthographic camera space centered at (rotLng, rotLat). */
export function projectPoint(v: Vec3, cosLng: number, sinLng: number, cosLat: number, sinLat: number): Vec3 {
	const x1 = v.x * cosLng - v.z * sinLng
	const z1 = v.x * sinLng + v.z * cosLng
	const y2 = v.y * cosLat - z1 * sinLat
	const z2 = v.y * sinLat + z1 * cosLat
	return { x: x1, y: y2, z: z2 }
}

/** Shortest signed angle delta in [-PI, PI]. */
export function wrapAngleDelta(delta: number): number {
	let d = ((delta + Math.PI) % (Math.PI * 2)) - Math.PI
	if (d < -Math.PI) d += Math.PI * 2
	return d
}

/** SLERP between two unit vectors on the sphere. */
export function slerpUnit(a: Vec3, b: Vec3, t: number): Vec3 {
	const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z))
	const omega = Math.acos(dot)
	if (omega < 1e-4) {
		return {
			x: a.x + (b.x - a.x) * t,
			y: a.y + (b.y - a.y) * t,
			z: a.z + (b.z - a.z) * t,
		}
	}
	const sinOmega = Math.sin(omega)
	const w0 = Math.sin((1 - t) * omega) / sinOmega
	const w1 = Math.sin(t * omega) / sinOmega
	return {
		x: a.x * w0 + b.x * w1,
		y: a.y * w0 + b.y * w1,
		z: a.z * w0 + b.z * w1,
	}
}

/** Spread co-located markers gently on a tiny ring so every node pin stays clickable. */
export function spreadColocatedNodes(
	nodes: GlobeNodeMarker[]
): (GlobeNodeMarker & { renderLat: number; renderLng: number })[] {
	const clusters: GlobeNodeMarker[][] = []
	for (const node of nodes) {
		const found = clusters.find(
			(group) => Math.abs(group[0].lat - node.lat) < 1.8 && Math.abs(group[0].lng - node.lng) < 1.8
		)
		if (found) found.push(node)
		else clusters.push([node])
	}

	const result: (GlobeNodeMarker & { renderLat: number; renderLng: number })[] = []
	for (const group of clusters) {
		if (group.length === 1) {
			result.push({ ...group[0], renderLat: group[0].lat, renderLng: group[0].lng })
			continue
		}
		const radiusDeg = Math.min(3.4, 1.9 + group.length * 0.35)
		group.forEach((node, idx) => {
			const angle = (idx / group.length) * Math.PI * 2 - Math.PI / 4
			result.push({
				...node,
				renderLat: Math.max(-80, Math.min(80, node.lat + Math.sin(angle) * radiusDeg * 0.85)),
				renderLng: node.lng + Math.cos(angle) * radiusDeg,
			})
		})
	}
	return result
}

export function globeQualityColor(level: QualityLevel, isOnline: boolean, isDark: boolean): string {
	if (!isOnline) return isDark ? "#fb7185" : "#e11d48"
	if (level === "good") return isDark ? "#34d399" : "#059669"
	if (level === "warn") return isDark ? "#fbbf24" : "#d97706"
	if (level === "bad") return isDark ? "#fb7185" : "#e11d48"
	return isDark ? "#38bdf8" : "#0284c7"
}

/** Pre-converted Natural Earth 110m land rings and equal-area land dots in 3D unit space. */
export const LAND_POLY_VECTORS: Vec3[][] = WORLD_LAND_POLYGONS.map((flat) => {
	const pts: Vec3[] = []
	for (let i = 0; i + 1 < flat.length; i += 2) {
		pts.push(latLngToUnit(flat[i + 1], flat[i]))
	}
	return pts
})

export const LAND_DOT_VECTORS: Vec3[] = (() => {
	const pts: Vec3[] = []
	for (let i = 0; i + 1 < WORLD_LAND_DOTS.length; i += 2) {
		pts.push(latLngToUnit(WORLD_LAND_DOTS[i + 1], WORLD_LAND_DOTS[i]))
	}
	return pts
})()
