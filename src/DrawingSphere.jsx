import {
  useState,
  useRef,
  useCallback,
  forwardRef,
  useImperativeHandle,
  useMemo,
} from 'react'
import { Vector3, DoubleSide } from 'three'

const CANVAS_WIDTH = 2048
const CANVAS_HEIGHT = 1024

const DrawingSphere = forwardRef(
  ({ brushColor, brushRadius, ...props }, ref) => {
    const canvasRef = useRef()
    const textureRef = useRef()
    const groupRef = useRef() // <-- 1. Add ref for the group
    const isDrawingRef = useRef(false)
    const lastUvRef = useRef(null)

    const [cursor, setCursor] = useState({
      visible: false,
      position: new Vector3(),
      normal: new Vector3(), // Normal isn't strictly needed for a sphere, but keeping for consistency if you want to use it later
    })

    if (!canvasRef.current) {
      const canvas = document.createElement('canvas')
      canvas.width = CANVAS_WIDTH
      canvas.height = CANVAS_HEIGHT
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
      canvasRef.current = canvas
    }

    useImperativeHandle(ref, () => ({
      getCanvas: () => canvasRef.current,
    }))

    // Calculate the 3D world-space size of the wireframe sphere cursor
    const sphereRadius = useMemo(() => {
      // Calculate world-space radius from canvas-space pixel radius
      return (brushRadius * Math.PI * 2) / CANVAS_WIDTH
    }, [brushRadius])

    const drawOnCanvas = useCallback(
      (uv, lastUv) => {
        const canvas = canvasRef.current
        const ctx = canvas.getContext('2d')
        if (!ctx) return

        const x = uv.x * canvas.width
        const y = (1 - uv.y) * canvas.height

        ctx.beginPath()
        ctx.fillStyle = brushColor
        ctx.strokeStyle = brushColor
        ctx.lineWidth = brushRadius * 2
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'

        if (lastUv) {
          const lastX = lastUv.x * canvas.width
          const lastY = (1 - lastUv.y) * canvas.height

          // --- FIX FOR UV WRAPPING ---
          const dx = uv.x - lastUv.x

          // Check for horizontal wrap (if dist is > 50% of texture width)
          if (Math.abs(dx) > 0.5) {
            const y_mid_canvas = (lastY + y) / 2 // Midpoint Y in canvas coords

            if (dx > 0) {
              // Wrapped from u=0 to u=1 (e.g., lastUv.x = 0.1, uv.x = 0.9)
              // This means we crossed the u=0 (left) edge.

              // 1. Draw from last point to left edge (x=0)
              ctx.moveTo(lastX, lastY)
              ctx.lineTo(0, y_mid_canvas)
              ctx.stroke()

              // 2. Draw from right edge (x=width) to new point
              ctx.beginPath()
              ctx.moveTo(canvas.width, y_mid_canvas)
              ctx.lineTo(x, y)
              ctx.stroke()
            } else {
              // Wrapped from u=1 to u=0 (e.g., lastUv.x = 0.9, uv.x = 0.1)
              // This means we crossed the u=1 (right) edge.

              // 1. Draw from last point to right edge (x=width)
              ctx.moveTo(lastX, lastY)
              ctx.lineTo(canvas.width, y_mid_canvas)
              ctx.stroke()

              // 2. Draw from left edge (x=0) to new point
              ctx.beginPath()
              ctx.moveTo(0, y_mid_canvas)
              ctx.lineTo(x, y)
              ctx.stroke()
            }
          } else {
            // No wrap, draw normal line
            ctx.moveTo(lastX, lastY)
            ctx.lineTo(x, y)
            ctx.stroke()
          }
          // --- END OF FIX ---
        } else {
          // This is the first point (onPointerDown)
          ctx.arc(x, y, brushRadius, 0, 2 * Math.PI)
          ctx.fill()
        }

        if (textureRef.current) {
          textureRef.current.needsUpdate = true
        }
      },
      [brushColor, brushRadius],
    )

    const handlePointerDown = useCallback(
      (e) => {
        if (e.button !== 0) return
        e.stopPropagation()
        isDrawingRef.current = true
        lastUvRef.current = null
        if (e.uv) {
          drawOnCanvas(e.uv, null)
        }
        setCursor((c) => ({ ...c, visible: false }))
      },
      [drawOnCanvas],
    )

    const handlePointerMove = useCallback(
      (e) => {
        // 2. Check for point, face, AND the groupRef
        if (e.point && e.face && groupRef.current) {
          // e.point is in WORLD space. We need to convert it to
          // the LOCAL space of the group, since the cursor
          // is a child of the group.
          const localPoint = groupRef.current.worldToLocal(e.point.clone())

          // 3. The normal is also in world space. We need to transform it
          // to the group's local rotation.
          // For vectors (like normals), we just apply the inverse rotation.
          const localNormal = e.face.normal
            .clone()
            .applyQuaternion(groupRef.current.quaternion.clone().invert())
            .normalize()

          setCursor({
            visible: !isDrawingRef.current,
            position: localPoint, // Use the local position
            normal: localNormal, // Use the local normal
          })
        }

        if (!isDrawingRef.current) return
        e.stopPropagation()
        if (e.uv) {
          drawOnCanvas(e.uv, lastUvRef.current)
          lastUvRef.current = e.uv
        }
      },
      [drawOnCanvas],
    )

    const handlePointerUp = useCallback((e) => {
      if (e.button !== 0) return
      isDrawingRef.current = false
      lastUvRef.current = null
      setCursor((c) => ({ ...c, visible: true }))
    }, [])

    const handlePointerLeave = useCallback(() => {
      isDrawingRef.current = false
      lastUvRef.current = null
      setCursor((c) => ({ ...c, visible: false }))
    }, [])

    return (
      <group ref={groupRef} {...props}> {/* <-- 1. Assign ref to group */}
        <mesh
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerLeave}
        >
          <sphereGeometry args={[1, 64, 64]} />
          <meshStandardMaterial metalness={0.1} roughness={0.7}>
            <canvasTexture
              ref={textureRef}
              attach="map"
              image={canvasRef.current}
            />
          </meshStandardMaterial>
        </mesh>

        {/* Wireframe sphere cursor */}
        {cursor.visible && (
          <mesh
            raycast={() => null} // Make cursor non-interactive
            // Position slightly off the surface to prevent z-fighting
            position={cursor.position
              .clone()
              .add(cursor.normal.clone().multiplyScalar(0.001))}
          >
            {/* Use sphere geometry for the cursor */}
            <sphereGeometry args={[sphereRadius, 32, 16]} />
            <meshBasicMaterial color={brushColor} transparent opacity={0.5} />
          </mesh>
        )}
      </group>
    )
  },
)

export default DrawingSphere