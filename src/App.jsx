import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  forwardRef,
  useImperativeHandle,
  useMemo,
} from 'react'
import { Canvas } from '@react-three/fiber' // Corrected import
import { OrbitControls } from '@react-three/drei'
import {
  TextureLoader,
  MeshStandardMaterial,
  MOUSE,
  Vector3,
  DoubleSide,
  CanvasTexture,
} from 'three'
// Removed: import DrawingSphere from './DrawingSphere'

// --- DrawingSphere Component ---
// (Previously in DrawingSphere.jsx, now included here)

const CANVAS_WIDTH = 2048
const CANVAS_HEIGHT = 1024
const MAX_UNDO_STEPS = 30

const DrawingSphere = forwardRef(
  (
    {
      brushColor,
      brushRadius,
      initialTexture = null,
      onHistoryChange,
      ...props
    },
    ref,
  ) => {
    const canvasRef = useRef()
    const textureRef = useRef()
    const groupRef = useRef()
    const isDrawingRef = useRef(false)
    const lastUvRef = useRef(null)

    // Refs for Undo/Redo stacks
    const undoStackRef = useRef([])
    const redoStackRef = useRef([])

    const [cursor, setCursor] = useState({
      visible: false,
      position: new Vector3(),
      normal: new Vector3(),
    })

    // This block now runs on first render *and* when the component
    // is re-mounted (which we force with the 'key' prop in App.jsx)
    if (!canvasRef.current) {
      const canvas = document.createElement('canvas')
      canvas.width = CANVAS_WIDTH
      canvas.height = CANVAS_HEIGHT
      const ctx = canvas.getContext('2d')

      if (initialTexture && initialTexture.image) {
        // 'edit' mode: Draw the existing texture
        try {
          // The texture.image is usually an <img> element
          ctx.drawImage(initialTexture.image, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
        } catch (e) {
          console.error('Error loading texture into canvas:', e)
          // Fallback to white if drawing fails
          ctx.fillStyle = 'white'
          ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
        }
      } else {
        // 'new' mode: Fill with white
        ctx.fillStyle = 'white'
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
      }
      canvasRef.current = canvas
    }

    // Helper to update history state in App component
    const updateHistory = (canUndo, canRedo) => {
      if (onHistoryChange) {
        onHistoryChange({ canUndo, canRedo })
      }
    }

    // --- Undo/Redo Logic ---

    const undo = useCallback(() => {
      const undoStack = undoStackRef.current
      const redoStack = redoStackRef.current
      if (undoStack.length === 0) return

      const canvas = canvasRef.current
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      // 1. Save current state to redo stack
      const currentData = ctx.getImageData(0, 0, canvas.width, canvas.height)
      redoStack.push(currentData)

      // 2. Pop from undo stack and restore it
      const lastState = undoStack.pop()
      ctx.putImageData(lastState, 0, 0)

      // 3. Update texture
      if (textureRef.current) {
        textureRef.current.needsUpdate = true
      }

      // 4. Update button state
      updateHistory(undoStack.length > 0, true)
    }, [onHistoryChange])

    const redo = useCallback(() => {
      const undoStack = undoStackRef.current
      const redoStack = redoStackRef.current
      if (redoStack.length === 0) return

      const canvas = canvasRef.current
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      // 1. Save current state to undo stack
      const currentData = ctx.getImageData(0, 0, canvas.width, canvas.height)
      undoStack.push(currentData)
      if (undoStack.length > MAX_UNDO_STEPS) {
        undoStack.shift()
      }

      // 2. Pop from redo stack and restore it
      const nextState = redoStack.pop()
      ctx.putImageData(nextState, 0, 0)

      // 3. Update texture
      if (textureRef.current) {
        textureRef.current.needsUpdate = true
      }

      // 4. Update button state
      updateHistory(true, redoStack.length > 0)
    }, [onHistoryChange])

    useImperativeHandle(ref, () => ({
      getCanvas: () => canvasRef.current,
      undo: undo,
      redo: redo,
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
              ctx.moveTo(lastX, lastY)
              ctx.lineTo(0, y_mid_canvas)
              ctx.stroke()
              ctx.beginPath()
              ctx.moveTo(canvas.width, y_mid_canvas)
              ctx.lineTo(x, y)
              ctx.stroke()
            } else {
              // Wrapped from u=1 to u=0 (e.g., lastUv.x = 0.9, uv.x = 0.1)
              // This means we crossed the u=1 (right) edge.
              ctx.moveTo(lastX, lastY)
              ctx.lineTo(canvas.width, y_mid_canvas)
              ctx.stroke()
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

        // --- Add to Undo Stack ---
        const canvas = canvasRef.current
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        const currentData = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const undoStack = undoStackRef.current
        undoStack.push(currentData)
        if (undoStack.length > MAX_UNDO_STEPS) {
          undoStack.shift() // Remove the oldest state
        }
        redoStackRef.current = [] // Clear redo stack
        updateHistory(true, false) // Update buttons
        // --- End Undo ---

        isDrawingRef.current = true
        lastUvRef.current = null
        if (e.uv) {
          drawOnCanvas(e.uv, null)
        }
        setCursor((c) => ({ ...c, visible: false }))
      },
      [drawOnCanvas, updateHistory],
    )

    const handlePointerMove = useCallback(
      (e) => {
        if (e.point && e.face && groupRef.current) {
          const localPoint = groupRef.current.worldToLocal(e.point.clone())
          const localNormal = e.face.normal
            .clone()
            .applyQuaternion(groupRef.current.quaternion.clone().invert())
            .normalize()
          setCursor({
            visible: !isDrawingRef.current,
            position: localPoint,
            normal: localNormal,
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
      <group ref={groupRef} {...props}>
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

        {cursor.visible && (
          <mesh
            raycast={() => null}
            position={cursor.position
              .clone()
              .add(cursor.normal.clone().multiplyScalar(0.001))}
          >
            <sphereGeometry args={[sphereRadius, 32, 16]} />
            <meshBasicMaterial color={brushColor} transparent opacity={0.5} />
          </mesh>
        )}
      </group>
    )
  },
)

// --- Shader Injection Functions ---

const handlePlanarOnBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader.replace(
    '#include <common>',
    `
    #include <common>
    varying vec2 vPlanarUv;
    `,
  )
  shader.vertexShader = shader.vertexShader.replace(
    '#include <uv_vertex>',
    `
    #include <uv_vertex>
    vPlanarUv = position.xy * 0.5 + 0.5;
    float yOffset = 0.3;
    vPlanarUv.y = 1.0 - (1.0 - vPlanarUv.y) / (1.0 - yOffset);
    `,
  )
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <common>',
    `
    #include <common>
    varying vec2 vPlanarUv;
    `,
  )
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <map_fragment>',
    `
    #ifdef USE_MAP
      vec4 texelColor = texture2D( map, vPlanarUv );
      diffuseColor *= texelColor;
    #endif
    `,
  )
}

// --- Sphere Component ---

function Sphere({ texture, projection, ...props }) {
  const meshRef = useRef()
  return (
    <mesh {...props} ref={meshRef}>
      <sphereGeometry args={[1, 64, 64]} />
      {projection === 'equirectangular' ? (
        <meshStandardMaterial
          key={`equirectangular-${texture ? texture.uuid : 'null'}`}
          map={texture}
        />
      ) : (
        <meshStandardMaterial
          key={`planar-${texture ? texture.uuid : 'null'}`}
          map={texture}
          onBeforeCompile={handlePlanarOnBeforeCompile}
        />
      )}
    </mesh>
  )
}

// --- Main App Component ---

export default function App() {
  // --- STATE ---
  const [mode, setMode] = useState('view') // 'view' or 'draw'
  const [drawingMode, setDrawingMode] = useState('new') // 'new' or 'edit'
  const [imageList, setImageList] = useState([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [currentTexture, setCurrentTexture] = useState(null)
  const [error, setError] = useState(null)
  const [projection, setProjection] = useState('equirectangular')

  // State for drawing tools
  const [brushRadius, setBrushRadius] = useState(5)
  const [brushColor, setBrushColor] = useState('#000000')

  // NEW: State for Undo/Redo buttons
  const [historyState, setHistoryState] = useState({
    canUndo: false,
    canRedo: false,
  })

  // --- REFS ---
  const objectUrlRef = useRef(null)
  const textureRef = useRef(null)
  const loaderRef = useRef(new TextureLoader())
  const drawingCanvasRef = useRef() // Ref to access DrawingSphere's canvas
  const lastDirHandleRef = useRef(null) // NEW: Ref to store last opened directory

  // --- Image Loading Effect ---
  useEffect(() => {
    if (mode === 'draw') return

    if (imageList.length === 0) {
      setCurrentTexture(null)
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
      if (textureRef.current) textureRef.current.dispose()
      objectUrlRef.current = null
      textureRef.current = null
      return
    }

    const loadFile = async () => {
      try {
        const item = imageList[currentIndex]
        if (!item) return

        let file
        if (item.source === 'handle') {
          file = await item.data.getFile()
        } else {
          file = item.data
        }

        const newObjectUrl = URL.createObjectURL(file)
        loaderRef.current.load(
          newObjectUrl,
          (loadedTexture) => {
            setCurrentTexture(loadedTexture)
            setError(null)
            if (textureRef.current) textureRef.current.dispose()
            textureRef.current = loadedTexture
            if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
            objectUrlRef.current = newObjectUrl
          },
          undefined,
          (err) => {
            console.error(err)
            setError('Error loading texture: ' + item.name)
          },
        )
      } catch (err) {
        console.error(err)
        setError('Error loading file: ' + err.message)
      }
    }
    loadFile()
  }, [imageList, currentIndex, mode])

  // --- Cleanup Effect ---
  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
      if (textureRef.current) textureRef.current.dispose()
      imageList.forEach((item) => URL.revokeObjectURL(item.thumbnailUrl))
    }
  }, [imageList])

  // --- NEW: Undo/Redo Handlers ---
  const handleUndo = useCallback(() => {
    if (drawingCanvasRef.current) {
      drawingCanvasRef.current.undo()
    }
  }, []) // Now wrapped in useCallback

  const handleRedo = useCallback(() => {
    if (drawingCanvasRef.current) {
      drawingCanvasRef.current.redo()
    }
  }, []) // Now wrapped in useCallback

  // --- NEW: Hotkey Listener ---
  useEffect(() => {
    const handleKeyDown = (e) => {
      // Only listen for hotkeys in draw mode
      if (mode !== 'draw') return

      const isCmdOrCtrl = e.metaKey || e.ctrlKey

      if (e.key.toLowerCase() === 'z') {
        if (isCmdOrCtrl && e.shiftKey) {
          // Redo
          e.preventDefault()
          handleRedo()
        } else if (isCmdOrCtrl) {
          // Undo
          e.preventDefault()
          handleUndo()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [mode, handleUndo, handleRedo]) // Add dependencies

  // --- UI Handlers ---

  const handleOpenDirectory = async () => {
    try {
      imageList.forEach((item) => URL.revokeObjectURL(item.thumbnailUrl))
      const dirHandle = await window.showDirectoryPicker()
      lastDirHandleRef.current = dirHandle // NEW: Store the handle
      const newImageList = []
      const imageExtensions = ['.png', '.jpg', '.jpeg', '.webp']

      for await (const entry of dirHandle.values()) {
        if (
          entry.kind === 'file' &&
          imageExtensions.some((ext) => entry.name.toLowerCase().endsWith(ext))
        ) {
          const file = await entry.getFile()
          const thumbnailUrl = URL.createObjectURL(file)
          newImageList.push({
            source: 'handle',
            data: entry,
            name: entry.name,
            thumbnailUrl: thumbnailUrl,
          })
        }
      }

      if (newImageList.length > 0) {
        newImageList.sort((a, b) => a.name.localeCompare(b.name))
        setImageList(newImageList)
        setCurrentIndex(0)
        setError(null)
      } else {
        setError('No images found in the selected directory.')
        setImageList([])
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        console.error(err)
        setError('Error opening directory: ' + err.message)
      }
    }
  }

  const handleNext = () => {
    if (imageList.length > 0) {
      setCurrentIndex((prev) => (prev + 1) % imageList.length)
    }
  }

  const handlePrevious = () => {
    if (imageList.length > 0) {
      setCurrentIndex((prev) => (prev - 1 + imageList.length) % imageList.length)
    }
  }

  // --- Drawing Mode Handlers ---

  const handleNew = () => {
    setDrawingMode('new')
    setMode('draw')
    setProjection('equirectangular')
    setHistoryState({ canUndo: false, canRedo: false }) // Reset history
  }

  const handleEdit = () => {
    if (imageList.length === 0 || !currentTexture) return
    setDrawingMode('edit')
    setMode('draw')
    setProjection('equirectangular')
    setHistoryState({ canUndo: false, canRedo: false }) // Reset history
  }

  const handleCancel = () => {
    setMode('view')
  }

  const handleSave = async () => {
    if (!drawingCanvasRef.current) return

    const canvas = drawingCanvasRef.current.getCanvas()
    if (!canvas) {
      setError('Error: Could not get drawing canvas.')
      return
    }
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'))

    if (drawingMode === 'edit') {
      // --- EDIT MODE: Overwrite existing file ---
      try {
        const item = imageList[currentIndex]
        if (!item) {
          setError('Error saving: No item to edit.')
          return
        }

        let newThumbnailUrl
        let fileForThumbnail

        if (item.source === 'handle') {
          const handle = item.data
          const writable = await handle.createWritable()
          await writable.write(blob)
          await writable.close()
          fileForThumbnail = new File([blob], item.name, { type: 'image/png' })
        } else if (item.source === 'file') {
          const newFile = new File([blob], item.name, { type: 'image/png' })
          item.data = newFile
          fileForThumbnail = newFile
        }

        newThumbnailUrl = URL.createObjectURL(fileForThumbnail)
        const updatedItem = { ...item, thumbnailUrl: newThumbnailUrl }
        const newList = [...imageList]
        newList[currentIndex] = updatedItem
        setImageList(newList)
        URL.revokeObjectURL(item.thumbnailUrl)
        setError(null)
      } catch (err) {
        console.error('Error saving file:', err)
        setError('Error saving file: ' + err.message)
      }
    } else {
      // --- NEW MODE: Create new file (in-memory) ---
      const name = `drawing_${Date.now()}.png`
      const file = new File([blob], name, { type: 'image/png' })
      const thumbnailUrl = URL.createObjectURL(file)
      const newItem = {
        source: 'file',
        data: file,
        name: name,
        thumbnailUrl: thumbnailUrl,
      }
      const newList = [...imageList, newItem].sort((a, b) =>
        a.name.localeCompare(b.name),
      )
      const newIndex = newList.findIndex((item) => item.name === name)
      setImageList(newList)
      setCurrentIndex(newIndex)
    }
    setMode('view')
  }

  // --- Wheel Handler (Brush Size) ---
  const handleWheel = (e) => {
    if (mode !== 'draw') return
    e.preventDefault()
    const delta = e.deltaY > 0 ? -1 : 1
    setBrushRadius((prev) => Math.max(1, Math.min(prev + delta, 50)))
  }

  // --- NEW: Save New Images to Disk ---
  const hasNewImages = useMemo(
    () => imageList.some((item) => item.source === 'file'),
    [imageList],
  )

  const handleSaveNewImages = async () => {
    let dirHandle = lastDirHandleRef.current
    try {
      // 1. Get Directory Handle
      if (!dirHandle) {
        dirHandle = await window.showDirectoryPicker()
        lastDirHandleRef.current = dirHandle
      }

      // 2. Map over images, save 'file' types, and update their items
      const newImageList = await Promise.all(
        imageList.map(async (item) => {
          if (item.source === 'file') {
            try {
              const file = item.data // This is a File object
              const fileHandle = await dirHandle.getFileHandle(file.name, {
                create: true,
              })
              const writable = await fileHandle.createWritable()
              await writable.write(file)
              await writable.close()
              // Return updated item
              return { ...item, source: 'handle', data: fileHandle }
            } catch (err) {
              console.error(`Error saving file ${item.name}:`, err)
              setError(`Error saving file ${item.name}.`)
              return item // Return original item on failure
            }
          }
          return item // Return unchanged 'handle' items
        }),
      )

      // 3. Update state
      setImageList(newImageList)
    } catch (err) {
      if (err.name !== 'AbortError') {
        console.error('Error saving new images:', err)
        setError('Error saving new images: ' + err.message)
      }
    }
  }

  // --- RENDER ---

  const hasFiles = imageList.length > 0

  // --- Render View UI ---
  const renderViewUI = () => (
    <>
      <button onClick={handleNew} style={{ marginLeft: '10px' }}>
        Create Drawing
      </button>
      <button
        onClick={handleEdit}
        style={{ marginLeft: '10px' }}
        disabled={!hasFiles}
      >
        Edit Drawing
      </button>

      <div className="navigation">
        <button onClick={handlePrevious} disabled={!hasFiles}>
          &lt; Prev
        </button>
        <span>
          {hasFiles ? `${currentIndex + 1} / ${imageList.length}` : 'No images'}
        </span>
        <button onClick={handleNext} disabled={!hasFiles}>
          Next &gt;
        </button>
      </div>

      <div className="projection-select">
        <label htmlFor="projection-mode">Projection: </label>
        <select
          id="projection-mode"
          value={projection}
          onChange={(e) => setProjection(e.target.value)}
          disabled={mode === 'draw'}
        >
          <option value="equirectangular">Equirectangular</option>
          <option value="planar">Planar</option>
        </select>
      </div>

      {hasFiles && (
        <div className="file-name">{imageList[currentIndex]?.name}</div>
      )}
    </>
  )

  // --- Render Draw UI ---
  const renderDrawUI = () => (
    <div className="draw-ui-container">
      <div className="draw-ui-header">
        <strong>
          Drawing Mode: {drawingMode === 'edit' ? 'Editing' : 'New'}
        </strong>
        <div className="draw-ui-buttons">
          <button onClick={handleSave} className="draw-save">
            Save
          </button>
          <button onClick={handleCancel} className="draw-cancel">
            Cancel
          </button>
        </div>
      </div>

      {/* --- NEW: Undo/Redo Buttons --- */}
      <div className="draw-ui-history" style={{ margin: '10px 0' }}>
        <button onClick={handleUndo} disabled={!historyState.canUndo}>
          Undo
        </button>
        <button
          onClick={handleRedo}
          disabled={!historyState.canRedo}
          style={{ marginLeft: '5px' }}
        >
          Redo
        </button>
      </div>

      <div className="slider-control">
        <label htmlFor="brush-radius">Brush Radius: {brushRadius}</label>
        <input
          type="range"
          id="brush-radius"
          min="1"
          max="50"
          step="1"
          value={brushRadius}
          onChange={(e) => setBrushRadius(parseInt(e.target.value, 10))}
        />
      </div>
      <div className="color-control">
        <label htmlFor="brush-color">Brush Color: </label>
        <input
          type="color"
          id="brush-color"
          value={brushColor}
          onChange={(e) => setBrushColor(e.target.value)}
        />
      </div>
    </div>
  )

  // --- App Return ---
  return (
    <div
      className={`app-container ${mode === 'draw' ? 'drawing-mode' : ''}`}
      onWheel={handleWheel}
    >
      <div className="main-content">
        <div className="ui-container">
          {mode === 'view' ? renderViewUI() : renderDrawUI()}
          {error && <div className="error-message">{error}</div>}
        </div>

        <Canvas camera={{ position: [0, 0.5, 2], fov: 75, near: 0.01 }}>
          <ambientLight intensity={1} />
          <directionalLight intensity={1} position={[0, 5, 3]} />

          {mode === 'view' ? (
            <Sphere texture={currentTexture} projection={projection} />
          ) : (
            <DrawingSphere
              ref={drawingCanvasRef}
              brushColor={brushColor}
              brushRadius={brushRadius}
              key={drawingMode === 'edit' ? currentTexture?.uuid : 'new'}
              initialTexture={drawingMode === 'edit' ? currentTexture : null}
              onHistoryChange={setHistoryState} // Pass callback
            />
          )}

          <mesh
            rotation={[-Math.PI / 2, 0, 0]}
            position={[0, 1 - (2 * 366) / 516, 0]}
          >
            <planeGeometry args={[50, 50]} />
            <meshStandardMaterial />
          </mesh>

          <OrbitControls
            enableDamping
            enablePan={false}
            enableZoom={mode === 'view'}
            maxPolarAngle={1.76}
            maxDistance={2}
            minDistance={mode === 'view' ? 1.1 : 2}
            mouseButtons={{
              LEFT: mode === 'view' ? MOUSE.ROTATE : MOUSE.DO_NOTHING,
              RIGHT: MOUSE.ROTATE,
              MIDDLE: MOUSE.ROTATE,
            }}
          />
        </Canvas>
      </div>

      {/* Hide sidebar in drawing mode */}
      {mode === 'view' && (
        <div className="image-sidebar flex flex-col">
          <button onClick={handleOpenDirectory}>Open Directory</button>
          {/* MODIFIED: Added flex flex-col */}
          <div className="image-list flex-grow overflow-y-auto">
            {' '}
            {/* MODIFIED: Added flex-grow and overflow */}
            {imageList.map((item, index) => (
              <div
                key={item.name}
                className={`image-list-item ${
                  index === currentIndex ? 'active' : ''
                }`}
                onClick={() => setCurrentIndex(index)}
                title={item.name}
              >
                <img
                  src={item.thumbnailUrl}
                  alt={item.name}
                  className="thumbnail"
                />
                <span className="filename">{item.name}</span>
              </div>
            ))}
          </div>
          {/* NEW: Footer for the save button */}
          <div className="p-3 border-t border-gray-700">
            <button
              onClick={handleSaveNewImages}
              disabled={!hasNewImages}
              className="w-full px-4 py-2 bg-blue-600 text-white rounded-lg disabled:bg-gray-500 disabled:cursor-not-allowed hover:bg-blue-700 transition-colors"
            >
              Save New Images to Folder...
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

