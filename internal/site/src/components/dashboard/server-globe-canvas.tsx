import { memo, useEffect, useMemo, useRef, useState } from "react"
import type { GeoLocation } from "@/lib/geo-locations"
import {
	DEG2RAD,
	LAND_DOT_VECTORS,
	LAND_POLY_VECTORS,
	globeQualityColor,
	latLngToUnit,
	projectPoint,
	slerpUnit,
	spreadColocatedNodes,
	wrapAngleDelta,
	type GlobeNodeMarker,
	type Vec3,
} from "@/lib/globe-math"

export type { GlobeNodeMarker }

interface ServerGlobeCanvasProps {
	nodes: GlobeNodeMarker[]
	anchor: GeoLocation
	selectedId: string | null
	hoveredId: string | null
	focusTarget: { lat: number; lng: number; seq: number } | null
	autoRotate: boolean
	onSelectNode: (id: string) => void
	onHoverNode: (id: string | null) => void
}

interface LabelBox {
	x: number
	y: number
	w: number
	h: number
}

function rectsOverlap(a: LabelBox, b: LabelBox, pad = 3): boolean {
	return !(a.x + a.w + pad < b.x || a.x > b.x + b.w + pad || a.y + a.h + pad < b.y || a.y > b.y + b.h + pad)
}

export const ServerGlobeCanvas = memo(function ServerGlobeCanvas({
	nodes,
	anchor,
	selectedId,
	hoveredId,
	focusTarget,
	autoRotate,
	onSelectNode,
	onHoverNode,
}: ServerGlobeCanvasProps) {
	const containerRef = useRef<HTMLDivElement>(null)
	const canvasRef = useRef<HTMLCanvasElement>(null)
	const [isDragging, setIsDragging] = useState(false)
	const [pointerHitId, setPointerHitId] = useState<string | null>(null)

	const nodeUnits = useMemo(
		() =>
			spreadColocatedNodes(nodes).map((n) => ({
				...n,
				unit: latLngToUnit(n.renderLat, n.renderLng),
			})),
		[nodes]
	)
	const anchorUnit = useMemo(() => latLngToUnit(anchor.lat, anchor.lng), [anchor.lat, anchor.lng])

	const stateRef = useRef({
		rotLng: 148 * DEG2RAD,
		rotLat: 26 * DEG2RAD,
		velLng: 0,
		velLat: 0,
		targetLng: null as number | null,
		targetLat: null as number | null,
		dragging: false,
		dragMoved: false,
		lastX: 0,
		lastY: 0,
		width: 420,
		height: 320,
		projectedPins: [] as { id: string; sx: number; sy: number; z: number }[],
	})

	const propsRef = useRef({ nodeUnits, anchorUnit, anchor, selectedId, hoveredId, autoRotate })
	propsRef.current = { nodeUnits, anchorUnit, anchor, selectedId, hoveredId, autoRotate }

	useEffect(() => {
		if (!focusTarget) return
		stateRef.current.targetLng = focusTarget.lng * DEG2RAD
		stateRef.current.targetLat = Math.max(-55, Math.min(60, focusTarget.lat)) * DEG2RAD
		stateRef.current.velLng = 0
		stateRef.current.velLat = 0
	}, [focusTarget])

	useEffect(() => {
		const container = containerRef.current
		const canvas = canvasRef.current
		if (!container || !canvas) return
		const ctx = canvas.getContext("2d")
		if (!ctx) return

		const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
		let rafId = 0
		let isVisible = true

		const renderFrame = (now: number, advancePhysics: boolean) => {
			const s = stateRef.current
			const {
				nodeUnits: curNodes,
				anchorUnit: curAnchor,
				anchor: curAnchorInfo,
				selectedId: selId,
				hoveredId: hovId,
				autoRotate: shouldRotate,
			} = propsRef.current

			if (advancePhysics && !s.dragging) {
				if (s.targetLng !== null && s.targetLat !== null) {
					const dLng = wrapAngleDelta(s.targetLng - s.rotLng)
					const dLat = s.targetLat - s.rotLat
					s.rotLng += dLng * 0.11
					s.rotLat += dLat * 0.11
					if (Math.abs(dLng) < 0.002 && Math.abs(dLat) < 0.002) {
						s.rotLng = s.targetLng
						s.rotLat = s.targetLat
						s.targetLng = null
						s.targetLat = null
					}
				} else {
					s.rotLng += s.velLng
					s.rotLat = Math.max(-1.05, Math.min(1.1, s.rotLat + s.velLat))
					s.velLng *= 0.92
					s.velLat *= 0.92
					if (Math.abs(s.velLng) < 0.0001) s.velLng = 0
					if (Math.abs(s.velLat) < 0.0001) s.velLat = 0
					if (shouldRotate && !reducedMotion && !hovId) {
						s.rotLng += 0.0018
					}
				}
			}

			const w = s.width
			const h = s.height
			const cx = w / 2
			const cy = h / 2
			const R = Math.min(w, h) * 0.435

			const isDark = document.documentElement.classList.contains("dark")
			const cosLng = Math.cos(s.rotLng)
			const sinLng = Math.sin(s.rotLng)
			const cosLat = Math.cos(s.rotLat)
			const sinLat = Math.sin(s.rotLat)

			ctx.clearRect(0, 0, w, h)

			// 1. Atmospheric halo
			const halo = ctx.createRadialGradient(cx, cy, R * 0.85, cx, cy, R * 1.18)
			halo.addColorStop(0, isDark ? "rgba(56, 189, 248, 0.18)" : "rgba(56, 189, 248, 0.22)")
			halo.addColorStop(0.6, "rgba(14, 165, 233, 0.06)")
			halo.addColorStop(1, "rgba(14, 165, 233, 0)")
			ctx.fillStyle = halo
			ctx.beginPath()
			ctx.arc(cx, cy, R * 1.18, 0, Math.PI * 2)
			ctx.fill()

			// 2. Ocean body
			const ocean = ctx.createRadialGradient(cx - R * 0.32, cy - R * 0.32, R * 0.08, cx, cy, R)
			if (isDark) {
				ocean.addColorStop(0, "#172744")
				ocean.addColorStop(0.6, "#0d172b")
				ocean.addColorStop(1, "#060c18")
			} else {
				ocean.addColorStop(0, "#ffffff")
				ocean.addColorStop(0.45, "#eef7ff")
				ocean.addColorStop(0.85, "#d6ecff")
				ocean.addColorStop(1, "#bae0fd")
			}
			ctx.save()
			ctx.beginPath()
			ctx.arc(cx, cy, R, 0, Math.PI * 2)
			ctx.fillStyle = ocean
			ctx.fill()
			ctx.clip()

			// 3. Latitude/longitude graticule
			ctx.strokeStyle = isDark ? "rgba(56, 189, 248, 0.09)" : "rgba(2, 132, 199, 0.11)"
			ctx.lineWidth = 0.75
			for (let lat = -60; lat <= 60; lat += 30) {
				ctx.beginPath()
				let drawing = false
				for (let lng = -180; lng <= 180; lng += 6) {
					const p = projectPoint(latLngToUnit(lat, lng), cosLng, sinLng, cosLat, sinLat)
					if (p.z > 0) {
						const sx = cx + p.x * R
						const sy = cy - p.y * R
						if (!drawing) {
							ctx.moveTo(sx, sy)
							drawing = true
						} else ctx.lineTo(sx, sy)
					} else drawing = false
				}
				ctx.stroke()
			}
			for (let lng = -180; lng < 180; lng += 30) {
				ctx.beginPath()
				let drawing = false
				for (let lat = -84; lat <= 84; lat += 6) {
					const p = projectPoint(latLngToUnit(lat, lng), cosLng, sinLng, cosLat, sinLat)
					if (p.z > 0) {
						const sx = cx + p.x * R
						const sy = cy - p.y * R
						if (!drawing) {
							ctx.moveTo(sx, sy)
							drawing = true
						} else ctx.lineTo(sx, sy)
					} else drawing = false
				}
				ctx.stroke()
			}

			// 4. Natural Earth 110m clipped continent polygons
			ctx.fillStyle = isDark ? "rgba(56, 189, 248, 0.14)" : "rgba(14, 116, 144, 0.14)"
			ctx.strokeStyle = isDark ? "rgba(125, 211, 252, 0.30)" : "rgba(2, 132, 199, 0.34)"
			ctx.lineWidth = 0.85

			for (const poly of LAND_POLY_VECTORS) {
				let anyVisible = false
				const proj: Vec3[] = new Array(poly.length)
				for (let i = 0; i < poly.length; i++) {
					const p = projectPoint(poly[i], cosLng, sinLng, cosLat, sinLat)
					proj[i] = p
					if (p.z > 0) anyVisible = true
				}
				if (!anyVisible) continue

				ctx.beginPath()
				let started = false
				for (let i = 0; i < proj.length; i++) {
					const cur = proj[i]
					const prev = proj[(i + proj.length - 1) % proj.length]
					if (cur.z >= 0) {
						if (prev.z < 0) {
							const t = -prev.z / (cur.z - prev.z)
							const hx = prev.x + (cur.x - prev.x) * t
							const hy = prev.y + (cur.y - prev.y) * t
							const len = Math.hypot(hx, hy) || 1
							const sx = cx + (hx / len) * R
							const sy = cy - (hy / len) * R
							if (!started) {
								ctx.moveTo(sx, sy)
								started = true
							} else ctx.lineTo(sx, sy)
						}
						const sx = cx + cur.x * R
						const sy = cy - cur.y * R
						if (!started) {
							ctx.moveTo(sx, sy)
							started = true
						} else ctx.lineTo(sx, sy)
					} else if (prev.z >= 0) {
						const t = prev.z / (prev.z - cur.z)
						const hx = prev.x + (cur.x - prev.x) * t
						const hy = prev.y + (cur.y - prev.y) * t
						const len = Math.hypot(hx, hy) || 1
						ctx.lineTo(cx + (hx / len) * R, cy - (hy / len) * R)
					}
				}
				if (started) {
					ctx.closePath()
					ctx.fill()
					ctx.stroke()
				}
			}

			// 5. Equal-area land dot matrix
			ctx.fillStyle = isDark ? "rgba(125, 211, 252, 0.48)" : "rgba(2, 132, 199, 0.36)"
			for (let i = 0; i < LAND_DOT_VECTORS.length; i++) {
				const p = projectPoint(LAND_DOT_VECTORS[i], cosLng, sinLng, cosLat, sinLat)
				if (p.z <= 0.04) continue
				ctx.beginPath()
				ctx.arc(cx + p.x * R, cy - p.y * R, 0.85 + p.z * 0.55, 0, Math.PI * 2)
				ctx.fill()
			}

			ctx.restore()

			// Sphere crisp rim
			ctx.beginPath()
			ctx.arc(cx, cy, R, 0, Math.PI * 2)
			ctx.strokeStyle = isDark ? "rgba(56, 189, 248, 0.32)" : "rgba(14, 165, 233, 0.36)"
			ctx.lineWidth = 1.25
			ctx.stroke()

			// 6. Geodesic 三网 flight arcs
			const activeId = hovId ?? selId
			const pulsePhase = reducedMotion ? 0.5 : (now % 2600) / 2600

			for (let idx = 0; idx < curNodes.length; idx++) {
				const node = curNodes[idx]
				const dot = Math.max(-1, Math.min(1, node.unit.x * curAnchor.x + node.unit.y * curAnchor.y + node.unit.z * curAnchor.z))
				const angularDist = Math.acos(dot)
				if (angularDist < 0.05) continue

				const isHighlighted = activeId === node.id
				const dimmed = Boolean(activeId && !isHighlighted)
				const arcLift = Math.min(0.28, 0.06 + angularDist * 0.13)
				const steps = 28
				const color = globeQualityColor(node.quality, node.isOnline, isDark)

				ctx.save()
				ctx.beginPath()
				let drawing = false
				for (let step = 0; step <= steps; step++) {
					const t = step / steps
					const u = slerpUnit(node.unit, curAnchor, t)
					const lift = 1 + Math.sin(t * Math.PI) * arcLift
					const p = projectPoint(u, cosLng, sinLng, cosLat, sinLat)
					const rSq = p.x * p.x + p.y * p.y
					if (p.z >= 0 || rSq * lift * lift > 1.01) {
						const sx = cx + p.x * R * lift
						const sy = cy - p.y * R * lift
						if (!drawing) {
							ctx.moveTo(sx, sy)
							drawing = true
						} else ctx.lineTo(sx, sy)
					} else drawing = false
				}
				ctx.strokeStyle = color
				ctx.globalAlpha = dimmed ? 0.16 : isHighlighted ? 0.92 : 0.52
				ctx.lineWidth = isHighlighted ? 2.1 : 1.25
				ctx.setLineDash(node.isOnline ? [] : [4, 4])
				ctx.stroke()
				ctx.setLineDash([])

				if (node.isOnline && !reducedMotion && !dimmed) {
					const tDot = (pulsePhase + idx * 0.19) % 1
					const uDot = slerpUnit(node.unit, curAnchor, tDot)
					const liftDot = 1 + Math.sin(tDot * Math.PI) * arcLift
					const pDot = projectPoint(uDot, cosLng, sinLng, cosLat, sinLat)
					if (pDot.z >= 0 || (pDot.x * pDot.x + pDot.y * pDot.y) * liftDot * liftDot > 1.01) {
						ctx.globalAlpha = 0.95
						ctx.fillStyle = color
						ctx.beginPath()
						ctx.arc(cx + pDot.x * R * liftDot, cy - pDot.y * R * liftDot, isHighlighted ? 2.8 : 2.1, 0, Math.PI * 2)
						ctx.fill()
					}
				}
				ctx.restore()
			}

			// 7. 三网 Anchor target ring
			const anchorProj = projectPoint(curAnchor, cosLng, sinLng, cosLat, sinLat)
			if (anchorProj.z > 0) {
				ctx.save()
				ctx.strokeStyle = isDark ? "rgba(56, 189, 248, 0.72)" : "rgba(2, 132, 199, 0.72)"
				ctx.lineWidth = 1.4
				ctx.setLineDash([2.5, 2.5])
				ctx.beginPath()
				ctx.arc(cx + anchorProj.x * R, cy - anchorProj.y * R, 8.5, 0, Math.PI * 2)
				ctx.stroke()
				ctx.setLineDash([])
				ctx.restore()
			}

			// 8. Node pins & collision-free labels
			const pins: { id: string; sx: number; sy: number; z: number }[] = []
			const frontNodes: { node: (typeof curNodes)[number]; sx: number; sy: number; z: number }[] = []

			for (const node of curNodes) {
				const p = projectPoint(node.unit, cosLng, sinLng, cosLat, sinLat)
				const sx = cx + p.x * R
				const sy = cy - p.y * R
				pins.push({ id: node.id, sx, sy, z: p.z })
				if (p.z > 0) {
					frontNodes.push({ node, sx, sy, z: p.z })
				} else {
					ctx.save()
					ctx.globalAlpha = 0.2
					ctx.fillStyle = globeQualityColor(node.quality, node.isOnline, isDark)
					ctx.beginPath()
					ctx.arc(sx, sy, 2.5, 0, Math.PI * 2)
					ctx.fill()
					ctx.restore()
				}
			}
			s.projectedPins = pins

			frontNodes.sort((a, b) => a.z - b.z)

			const pulseRing = reducedMotion ? 0.5 : (now % 2000) / 2000
			const occupied: LabelBox[] = []

			for (const { node, sx, sy } of frontNodes) {
				const isFocus = node.id === selId || node.id === hovId
				const color = globeQualityColor(node.quality, node.isOnline, isDark)

				if (node.isOnline && !reducedMotion) {
					ctx.save()
					ctx.strokeStyle = color
					ctx.globalAlpha = (1 - pulseRing) * (isFocus ? 0.7 : 0.42)
					ctx.lineWidth = isFocus ? 1.8 : 1.2
					ctx.beginPath()
					ctx.arc(sx, sy, 5 + pulseRing * (isFocus ? 13 : 9), 0, Math.PI * 2)
					ctx.stroke()
					ctx.restore()
				}

				ctx.save()
				ctx.fillStyle = isDark ? "#0b1324" : "#ffffff"
				ctx.beginPath()
				ctx.arc(sx, sy, isFocus ? 6.8 : 5.1, 0, Math.PI * 2)
				ctx.fill()
				ctx.fillStyle = color
				ctx.beginPath()
				ctx.arc(sx, sy, isFocus ? 4.8 : 3.6, 0, Math.PI * 2)
				ctx.fill()
				ctx.restore()

				const labelText = node.shortName
				ctx.font = isFocus
					? '600 11px Inter, -apple-system, "HarmonyOS Sans SC", sans-serif'
					: '500 10px Inter, -apple-system, "HarmonyOS Sans SC", sans-serif'
				const textW = ctx.measureText(labelText).width
				const boxW = textW + 12
				const boxH = 18

				// Try right, left, top, bottom placements to maximize legible decluttered labels
				const candidates: LabelBox[] = [
					{ x: sx + 9, y: sy - boxH / 2, w: boxW, h: boxH },
					{ x: sx - 9 - boxW, y: sy - boxH / 2, w: boxW, h: boxH },
					{ x: sx - boxW / 2, y: sy - boxH - 8, w: boxW, h: boxH },
					{ x: sx - boxW / 2, y: sy + 9, w: boxW, h: boxH },
				]

				let chosen: LabelBox | null = null
				for (const cand of candidates) {
					if (cand.x < 4 || cand.x + cand.w > w - 4 || cand.y < 4 || cand.y + cand.h > h - 4) continue
					if (isFocus || !occupied.some((r) => rectsOverlap(cand, r, 3))) {
						chosen = cand
						break
					}
				}

				if (chosen) {
					occupied.push(chosen)
					ctx.save()
					ctx.fillStyle = isDark ? "rgba(15, 23, 42, 0.90)" : "rgba(255, 255, 255, 0.94)"
					ctx.strokeStyle = isFocus
						? color
						: isDark
							? "rgba(71, 85, 105, 0.75)"
							: "rgba(186, 214, 240, 0.95)"
					ctx.lineWidth = isFocus ? 1.3 : 0.9
					ctx.beginPath()
					ctx.roundRect(chosen.x, chosen.y, chosen.w, chosen.h, 6)
					ctx.fill()
					ctx.stroke()

					ctx.fillStyle = isDark ? "#f8fafc" : "#0f172a"
					ctx.textBaseline = "middle"
					ctx.fillText(labelText, chosen.x + 6, chosen.y + chosen.h / 2 + 0.5)
					ctx.restore()
				}
			}

			// Collision-checked anchor label placed neatly clear of node badges
			if (anchorProj.z > 0.35 && curAnchorInfo.city) {
				const ax = cx + anchorProj.x * R
				const ay = cy - anchorProj.y * R
				const badge = `三网锚点 · ${curAnchorInfo.city}`
				ctx.font = '500 9.5px Inter, -apple-system, "HarmonyOS Sans SC", sans-serif'
				const bw = ctx.measureText(badge).width + 10
				const bh = 16
				const anchorBox: LabelBox = { x: ax - bw / 2, y: ay + 14, w: bw, h: bh }
				if (!occupied.some((r) => rectsOverlap(anchorBox, r, 2))) {
					ctx.save()
					ctx.fillStyle = isDark ? "rgba(14, 165, 233, 0.16)" : "rgba(224, 242, 254, 0.92)"
					ctx.strokeStyle = isDark ? "rgba(56, 189, 248, 0.45)" : "rgba(14, 165, 233, 0.45)"
					ctx.lineWidth = 0.8
					ctx.beginPath()
					ctx.roundRect(anchorBox.x, anchorBox.y, anchorBox.w, anchorBox.h, 5)
					ctx.fill()
					ctx.stroke()
					ctx.fillStyle = isDark ? "#7dd3fc" : "#0369a1"
					ctx.textBaseline = "middle"
					ctx.fillText(badge, anchorBox.x + 5, anchorBox.y + anchorBox.h / 2 + 0.5)
					ctx.restore()
				}
			}
		}

		const updateSize = () => {
			const rect = container.getBoundingClientRect()
			const width = Math.max(240, Math.round(rect.width))
			const height = Math.max(240, Math.round(rect.height))
			const dpr = Math.min(window.devicePixelRatio || 1, 2)
			const nextW = Math.round(width * dpr)
			const nextH = Math.round(height * dpr)
			const changed = canvas.width !== nextW || canvas.height !== nextH
			stateRef.current.width = width
			stateRef.current.height = height
			if (changed) {
				canvas.width = nextW
				canvas.height = nextH
				ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
				renderFrame(performance.now(), false)
			}
		}

		updateSize()
		const ro = new ResizeObserver(updateSize)
		ro.observe(container)

		const io = new IntersectionObserver(
			(entries) => {
				isVisible = entries[0]?.isIntersecting ?? true
				if (isVisible) renderFrame(performance.now(), false)
			},
			{ threshold: 0.05 }
		)
		io.observe(container)

		const tick = (now: number) => {
			rafId = requestAnimationFrame(tick)
			if (!isVisible) return
			renderFrame(now, true)
		}

		rafId = requestAnimationFrame(tick)
		return () => {
			cancelAnimationFrame(rafId)
			ro.disconnect()
			io.disconnect()
		}
	}, [])

	const hitTestPin = (clientX: number, clientY: number): string | null => {
		const canvas = canvasRef.current
		if (!canvas) return null
		const rect = canvas.getBoundingClientRect()
		const mx = clientX - rect.left
		const my = clientY - rect.top
		let bestId: string | null = null
		let bestDist = 18
		for (const pin of stateRef.current.projectedPins) {
			if (pin.z <= 0) continue
			const d = Math.hypot(pin.sx - mx, pin.sy - my)
			if (d < bestDist) {
				bestDist = d
				bestId = pin.id
			}
		}
		return bestId
	}

	const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
		e.currentTarget.setPointerCapture(e.pointerId)
		stateRef.current.dragging = true
		stateRef.current.dragMoved = false
		stateRef.current.lastX = e.clientX
		stateRef.current.lastY = e.clientY
		stateRef.current.targetLng = null
		stateRef.current.targetLat = null
		setIsDragging(true)
	}

	const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
		const s = stateRef.current
		if (s.dragging) {
			const dx = e.clientX - s.lastX
			const dy = e.clientY - s.lastY
			if (Math.abs(dx) > 2 || Math.abs(dy) > 2) s.dragMoved = true
			s.lastX = e.clientX
			s.lastY = e.clientY
			const scale = 0.0068
			s.rotLng -= dx * scale
			s.rotLat = Math.max(-1.05, Math.min(1.1, s.rotLat + dy * scale))
			s.velLng = -dx * scale * 0.45
			s.velLat = dy * scale * 0.35
			return
		}
		const hit = hitTestPin(e.clientX, e.clientY)
		if (hit !== pointerHitId) {
			setPointerHitId(hit)
			onHoverNode(hit)
		}
	}

	const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
		const s = stateRef.current
		const wasMoved = s.dragMoved
		s.dragging = false
		setIsDragging(false)
		if (!wasMoved) {
			const hit = hitTestPin(e.clientX, e.clientY)
			if (hit) onSelectNode(hit)
		}
	}

	const handlePointerLeave = () => {
		stateRef.current.dragging = false
		setIsDragging(false)
		if (pointerHitId !== null) {
			setPointerHitId(null)
			onHoverNode(null)
		}
	}

	return (
		<div ref={containerRef} className="relative w-full h-[300px] sm:h-[340px] select-none touch-none">
			<canvas
				ref={canvasRef}
				onPointerDown={handlePointerDown}
				onPointerMove={handlePointerMove}
				onPointerUp={handlePointerUp}
				onPointerCancel={handlePointerLeave}
				onPointerLeave={handlePointerLeave}
				aria-label="Interactive 3D server locations globe"
				className={
					isDragging
						? "w-full h-full cursor-grabbing block"
						: pointerHitId
							? "w-full h-full cursor-pointer block"
							: "w-full h-full cursor-grab block"
				}
			/>
		</div>
	)
})
