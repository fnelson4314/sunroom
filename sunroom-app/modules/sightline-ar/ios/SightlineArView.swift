import ARKit
import CoreImage
import ImageIO
import ExpoModulesCore
import SceneKit
import UIKit

/// The live AR camera. Deliberately thin: it finds the ground, draws whatever
/// shapes JS hands it (in ARKit world metres), answers "where is the centre of
/// the screen aiming on the ground", and takes the photo with the exact camera
/// pose and lens. It also opens the doors and windows JS says open, reports
/// where a tap points, and saves and reloads the place it has mapped (an
/// ARWorldMap) so a rep can pick up where they left off. Every decision about
/// the room lives in utils/arCapture.ts, where it is tested without a device.
class SightlineArView: ExpoView, ARSCNViewDelegate, ARSessionDelegate {
  let onStatus = EventDispatcher()
  let onError = EventDispatcher()
  let onTap = EventDispatcher()
  let onPins = EventDispatcher()

  private let sceneView = ARSCNView(frame: .zero)
  private let shapesNode = SCNNode()

  // Plane nodes are added on SceneKit's render thread and shown/hidden from
  // the main thread, so every touch of the table goes through the lock.
  private let planeLock = NSLock()
  private var planeNodes: [UUID: SCNNode] = [:]
  private var showPlanes = false

  /// Every point of every shape, for the "whole room in view" check.
  private var shapePoints: [SIMD3<Float>] = []

  private var wantActive = true
  private var running = false
  private var capturing = false
  private var lastStatusAt: TimeInterval = 0
  /// Recent camera poses, for "held steady".
  private var poses: [(t: TimeInterval, m: simd_float4x4)] = []

  /// The moving parts (a door leaf, a window sash): `holder` turns or slides,
  /// `inner` holds the part's shapes at their world places, offset so the
  /// holder turns about the hinge.
  private var partNodes: [String: (holder: SCNNode, inner: SCNNode)] = [:]
  private var motions: [String: ArMotionRecord] = [:]
  /// How open each unit is meant to be (0 shut, 1 open), kept when the shapes
  /// are drawn again (the slide stepper) so an open door stays open.
  private var openAmount: [String: Float] = [:]
  /// Units on the move: a tap then is ignored, as in the 3D view.
  private var moving: Set<String> = []
  private lazy var tapRecognizer: UITapGestureRecognizer = {
    let tap = UITapGestureRecognizer(target: self, action: #selector(SightlineArView.handleTap(_:)))
    tap.cancelsTouchesInView = false
    return tap
  }()

  /// "none", or after loadWorldMap "searching" until ARKit has recognised
  /// the place, then "found": the world's coordinates are the saved ones.
  private var mapState = "none"

  /// The points the rep has set, as ARAnchors (pin()). ARKit moves an anchor
  /// when it corrects its map as the rep walks; the points JS holds as plain
  /// world coordinates do not move with it, which drew the room a foot off
  /// from the far corner. onPins reports where the anchors are now.
  private var pinIds: [UUID] = []
  private var pinAt: [UUID: SIMD3<Float>] = [:]
  private var pinSent: [SIMD3<Float>] = []
  private var sawRelocalizing = false
  private var normalSinceLoad = 0
  /// What LiDAR has measured (SightlineArMesh); empty without LiDAR.
  private let mesh = SightlineArMesh()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = .black
    sceneView.delegate = self
    sceneView.session.delegate = self
    sceneView.automaticallyUpdatesLighting = true
    sceneView.autoenablesDefaultLighting = true
    sceneView.rendersContinuously = true
    // The design's thin frame members shimmer and stair-step without it.
    sceneView.antialiasingMode = .multisampling4X
    sceneView.scene.rootNode.addChildNode(shapesNode)
    addSubview(sceneView)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    sceneView.frame = bounds
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil && wantActive {
      start()
    } else {
      pause()
    }
  }

  deinit {
    sceneView.session.pause()
  }

  // MARK: Session

  func setActive(_ active: Bool) {
    wantActive = active
    if active && window != nil {
      start()
    } else if !active {
      pause()
    }
  }

  private func makeConfiguration() -> ARWorldTrackingConfiguration {
    let config = ARWorldTrackingConfiguration()
    // Vertical too (2026-12-13): the house wall where the room meets it, so a
    // point aimed at its foot stops there instead of carrying on under the
    // house (aim's wallHit). Only horizontal planes are drawn or counted.
    config.planeDetection = [.horizontal, .vertical]
    config.worldAlignment = .gravity
    config.isAutoFocusEnabled = true
    // LiDAR (every work iPad and phone): measure the yard and the house as a
    // mesh, so aims land on the real surface (SightlineArMesh).
    if SightlineArMesh.supported {
      config.sceneReconstruction = .mesh
    }
    if #available(iOS 16.0, *) {
      // The video format ARKit recommends for full-resolution stills, so the
      // photo sent to the render is the camera's best, not the preview's.
      if let format = ARWorldTrackingConfiguration.recommendedVideoFormatForHighResolutionFrameCapturing {
        config.videoFormat = format
      }
    }
    return config
  }

  private func start() {
    guard !running else { return }
    guard ARWorldTrackingConfiguration.isSupported else {
      onError(["code": "unsupported", "message": "This device can't run AR."])
      return
    }
    sceneView.session.run(makeConfiguration(), options: [])
    running = true
  }

  private func pause() {
    guard running else { return }
    sceneView.session.pause()
    running = false
  }

  func resetSession() {
    planeLock.lock()
    planeNodes.removeAll()
    planeLock.unlock()
    poses.removeAll()
    mapState = "none"
    clearPins()
    mesh.clear()
    sceneView.session.run(makeConfiguration(), options: [.resetTracking, .removeExistingAnchors])
    running = true
  }

  // MARK: Saved places (ARWorldMap)

  /// Saves what ARKit has mapped of the place so far under `key`. Resolves
  /// with the file's size and how well mapped it was.
  func saveWorldMap(_ key: String, promise: Promise) {
    guard running else {
      promise.reject("E_NOT_RUNNING", "The camera isn't running")
      return
    }
    let mapping = SightlineArView.mappingName(sceneView.session.currentFrame?.worldMappingStatus)
    sceneView.session.getCurrentWorldMap { map, error in
      guard let map else {
        promise.reject("E_NO_MAP", error?.localizedDescription ?? "Nothing mapped yet")
        return
      }
      DispatchQueue.global(qos: .utility).async {
        do {
          let data = try NSKeyedArchiver.archivedData(withRootObject: map, requiringSecureCoding: true)
          guard let url = SightlineArMaps.url(key) else {
            promise.reject("E_KEY", "No key to save the map under")
            return
          }
          try data.write(to: url, options: .atomic)
          SightlineArMaps.prune(keeping: url)
          promise.resolve(["bytes": data.count, "mapping": mapping])
        } catch {
          promise.reject("E_SAVE", error.localizedDescription)
        }
      }
    }
  }

  /// Runs the session on the map saved under `key`. ARKit then reports
  /// relocalizing until the camera sees enough of the place it knows; from
  /// then on the world's coordinates are the ones the saved points use.
  func loadWorldMap(_ key: String, promise: Promise) {
    guard ARWorldTrackingConfiguration.isSupported, let url = SightlineArMaps.url(key) else {
      promise.resolve(false)
      return
    }
    DispatchQueue.global(qos: .userInitiated).async {
      guard let data = try? Data(contentsOf: url),
        let map = try? NSKeyedUnarchiver.unarchivedObject(ofClass: ARWorldMap.self, from: data)
      else {
        promise.resolve(false)
        return
      }
      DispatchQueue.main.async { [weak self] in
        guard let self else {
          promise.resolve(false)
          return
        }
        self.planeLock.lock()
        self.planeNodes.removeAll()
        self.planeLock.unlock()
        self.poses.removeAll()
        let config = self.makeConfiguration()
        config.initialWorldMap = map
        self.mapState = "searching"
        self.sawRelocalizing = false
        self.normalSinceLoad = 0
        self.clearPins()
        self.mesh.clear()
        self.sceneView.session.run(config, options: [.resetTracking, .removeExistingAnchors])
        self.running = true
        promise.resolve(true)
      }
    }
  }

  private static func mappingName(_ status: ARFrame.WorldMappingStatus?) -> String {
    switch status {
    case .some(.limited): return "limited"
    case .some(.extending): return "extending"
    case .some(.mapped): return "mapped"
    default: return "notAvailable"
    }
  }

  // MARK: Planes (the "grid on the lawn")

  func setShowPlanes(_ show: Bool) {
    planeLock.lock()
    showPlanes = show
    let nodes = Array(planeNodes.values)
    planeLock.unlock()
    for node in nodes {
      node.isHidden = !show
    }
  }

  private lazy var planeMaterial: SCNMaterial = {
    let material = SCNMaterial()
    material.diffuse.contents = SightlineArView.gridImage()
    material.diffuse.wrapS = .repeat
    material.diffuse.wrapT = .repeat
    material.lightingModel = .constant
    material.isDoubleSided = true
    material.writesToDepthBuffer = false
    material.transparency = 0.9
    return material
  }()

  /// A light grid: white lines on clear, one cell per tile.
  private static func gridImage() -> UIImage {
    let size = CGSize(width: 64, height: 64)
    let renderer = UIGraphicsImageRenderer(size: size)
    return renderer.image { ctx in
      UIColor(white: 1, alpha: 0.12).setFill()
      ctx.fill(CGRect(origin: .zero, size: size))
      UIColor(white: 1, alpha: 0.75).setStroke()
      ctx.cgContext.setLineWidth(2)
      ctx.cgContext.stroke(CGRect(x: 1, y: 1, width: size.width - 2, height: size.height - 2))
    }
  }

  func renderer(_ renderer: SCNSceneRenderer, didAdd node: SCNNode, for anchor: ARAnchor) {
    if let meshAnchor = anchor as? ARMeshAnchor {
      // The scanned mesh, drawn as a light wire grid wherever the lawn grid
      // is shown.
      let child = SCNNode(geometry: SightlineArMesh.geometry(meshAnchor))
      planeLock.lock()
      child.isHidden = !showPlanes
      planeNodes[anchor.identifier] = child
      planeLock.unlock()
      node.addChildNode(child)
      return
    }
    guard let plane = anchor as? ARPlaneAnchor, plane.alignment == .horizontal,
      let device = sceneView.device, let geometry = ARSCNPlaneGeometry(device: device)
    else { return }
    geometry.update(from: plane.geometry)
    // Each plane its own copy: the grid's scale is set per plane, and on one
    // shared material the last plane updated set it for every plane (a small
    // patch found nearby turned the whole lawn's grid into big squares).
    geometry.firstMaterial = (planeMaterial.copy() as? SCNMaterial) ?? planeMaterial
    let child = SCNNode(geometry: geometry)
    applyGridScale(child, plane: plane)
    planeLock.lock()
    child.isHidden = !showPlanes
    planeNodes[anchor.identifier] = child
    planeLock.unlock()
    node.addChildNode(child)
  }

  func renderer(_ renderer: SCNSceneRenderer, didUpdate node: SCNNode, for anchor: ARAnchor) {
    if let meshAnchor = anchor as? ARMeshAnchor {
      planeLock.lock()
      let child = planeNodes[anchor.identifier]
      planeLock.unlock()
      child?.geometry = SightlineArMesh.geometry(meshAnchor)
      return
    }
    guard let plane = anchor as? ARPlaneAnchor else { return }
    planeLock.lock()
    let child = planeNodes[anchor.identifier]
    planeLock.unlock()
    guard let child, let geometry = child.geometry as? ARSCNPlaneGeometry else { return }
    geometry.update(from: plane.geometry)
    applyGridScale(child, plane: plane)
  }

  func renderer(_ renderer: SCNSceneRenderer, didRemove node: SCNNode, for anchor: ARAnchor) {
    planeLock.lock()
    planeNodes.removeValue(forKey: anchor.identifier)
    planeLock.unlock()
  }

  /// ARSCNPlaneGeometry's texture runs 0-1 across the plane; repeat the grid
  /// tile about every 30 cm of lawn so it reads as ground at any size.
  private func applyGridScale(_ node: SCNNode, plane: ARPlaneAnchor) {
    let w = max(0.3, Float(planeSize(plane).width))
    let h = max(0.3, Float(planeSize(plane).height))
    node.geometry?.firstMaterial?.diffuse.contentsTransform = SCNMatrix4MakeScale(w / 0.3, h / 0.3, 1)
  }

  private func planeSize(_ plane: ARPlaneAnchor) -> CGSize {
    if #available(iOS 16.0, *) {
      return CGSize(width: CGFloat(plane.planeExtent.width), height: CGFloat(plane.planeExtent.height))
    }
    return CGSize(width: CGFloat(plane.extent.x), height: CGFloat(plane.extent.z))
  }

  // MARK: Shapes

  func setShapes(_ shapes: [ArShapeRecord]) {
    SCNTransaction.begin()
    SCNTransaction.disableActions = true
    for child in shapesNode.childNodes {
      child.removeFromParentNode()
    }
    partNodes.removeAll()
    var all: [SIMD3<Float>] = []
    for shape in shapes {
      let points = shape.points.compactMap { p -> SIMD3<Float>? in
        p.count >= 3 ? SIMD3<Float>(Float(p[0]), Float(p[1]), Float(p[2])) : nil
      }
      guard points.count >= 2 else { continue }
      all.append(contentsOf: points)
      let parent = shape.part.isEmpty ? shapesNode : partNode(shape.part)
      let color = SightlineArView.color(shape.color)
      if shape.kind == "fill" {
        if let node = fillNode(points, color: color, opacity: shape.opacity, solid: shape.solid) {
          parent.addChildNode(node)
        }
      } else {
        for node in lineNodes(points, color: color, width: Float(shape.width), dashed: shape.dashed) {
          parent.addChildNode(node)
        }
      }
    }
    // Drawn again with a door open: it stays open.
    for part in partNodes.keys {
      pose(part)
    }
    SCNTransaction.commit()
    shapePoints = all
  }

  // MARK: Opening doors and windows (the 3D view's markSwing / markSlider)

  private func partNode(_ part: String) -> SCNNode {
    if let existing = partNodes[part] { return existing.inner }
    let holder = SCNNode()
    let inner = SCNNode()
    holder.addChildNode(inner)
    shapesNode.addChildNode(holder)
    partNodes[part] = (holder, inner)
    return inner
  }

  func setMotions(_ list: [ArMotionRecord]) {
    var next: [String: ArMotionRecord] = [:]
    for m in list where !m.part.isEmpty {
      next[m.part] = m
    }
    motions = next
    let units = Set(list.map { $0.unit })
    openAmount = openAmount.filter { units.contains($0.key) }
    SCNTransaction.begin()
    SCNTransaction.disableActions = true
    for part in partNodes.keys {
      pose(part)
    }
    SCNTransaction.commit()
  }

  /// Places a part as open as its unit is meant to be: turned about world up
  /// through its hinge, or slid. Inside an animating transaction this is the
  /// animation's end.
  private func pose(_ part: String) {
    guard let nodes = partNodes[part] else { return }
    guard let m = motions[part] else {
      nodes.holder.simdTransform = matrix_identity_float4x4
      nodes.inner.simdTransform = matrix_identity_float4x4
      return
    }
    let k = openAmount[m.unit] ?? 0
    let pivot = SightlineArView.vector(m.pivot)
    let travel = SightlineArView.vector(m.travel)
    nodes.inner.simdPosition = -pivot
    nodes.holder.simdPosition = pivot + travel * k
    nodes.holder.simdOrientation = simd_quatf(angle: Float(m.angle) * k, axis: SIMD3<Float>(0, 1, 0))
  }

  func toggle(_ unit: String) -> Bool {
    guard !moving.contains(unit) else { return false }
    let parts = motions.values.filter { $0.unit == unit }.map { $0.part }.filter { partNodes[$0] != nil }
    guard !parts.isEmpty else { return false }
    openAmount[unit] = (openAmount[unit] ?? 0) > 0.5 ? 0 : 1
    moving.insert(unit)
    SCNTransaction.begin()
    // scene.html: SLIDE_MS 520, easeInOutQuad.
    SCNTransaction.animationDuration = 0.52
    SCNTransaction.animationTimingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
    SCNTransaction.completionBlock = { [weak self] in
      DispatchQueue.main.async { self?.moving.remove(unit) }
    }
    for part in parts {
      pose(part)
    }
    SCNTransaction.commit()
    return true
  }

  func setTappable(_ on: Bool) {
    if on {
      if tapRecognizer.view == nil { sceneView.addGestureRecognizer(tapRecognizer) }
    } else if tapRecognizer.view != nil {
      sceneView.removeGestureRecognizer(tapRecognizer)
    }
  }

  /// Where a tap points: a ray from the camera through the tapped spot, in
  /// world metres. JS finds what it lands on (utils/arCapture pickMotion).
  @objc private func handleTap(_ gesture: UITapGestureRecognizer) {
    guard gesture.state == .ended else { return }
    let at = gesture.location(in: sceneView)
    let near = sceneView.unprojectPoint(SCNVector3(Float(at.x), Float(at.y), 0))
    let far = sceneView.unprojectPoint(SCNVector3(Float(at.x), Float(at.y), 1))
    let origin = SIMD3<Float>(near.x, near.y, near.z)
    let span = SIMD3<Float>(far.x, far.y, far.z) - origin
    guard simd_length(span) > 0 else { return }
    onTap([
      "origin": SightlineArView.array(origin),
      "direction": SightlineArView.array(simd_normalize(span)),
    ])
  }

  private static func vector(_ v: [Double]) -> SIMD3<Float> {
    return v.count >= 3 ? SIMD3<Float>(Float(v[0]), Float(v[1]), Float(v[2])) : SIMD3<Float>(0, 0, 0)
  }

  private func fillNode(_ points: [SIMD3<Float>], color: UIColor, opacity: Double, solid: Bool) -> SCNNode? {
    guard points.count >= 3 else { return nil }
    let vertices = points.map { SCNVector3($0.x, $0.y, $0.z) }
    var indices: [Int32] = []
    for i in 1..<(points.count - 1) {
      indices.append(contentsOf: [0, Int32(i), Int32(i + 1)])
    }
    let geometry = SCNGeometry(
      sources: [SCNGeometrySource(vertices: vertices)],
      elements: [SCNGeometryElement(indices: indices, primitiveType: .triangles)]
    )
    let material = SCNMaterial()
    material.diffuse.contents = color
    material.lightingModel = .constant
    material.isDoubleSided = true
    let node = SCNNode(geometry: geometry)
    if solid {
      // Drawn first and into the depth buffer, so the frame members and glass
      // behind a panel or the roof are hidden by it, as they are in the 3D view.
      material.transparency = 1
      material.writesToDepthBuffer = true
      node.renderingOrder = 5
    } else {
      // Glass and the guides: see-through, and never hiding anything.
      material.transparency = CGFloat(max(0, min(1, opacity)))
      material.writesToDepthBuffer = false
      node.renderingOrder = 10
    }
    geometry.materials = [material]
    return node
  }

  private func lineNodes(_ points: [SIMD3<Float>], color: UIColor, width: Float, dashed: Bool) -> [SCNNode] {
    let material = SCNMaterial()
    material.diffuse.contents = color
    material.lightingModel = .constant
    var nodes: [SCNNode] = []
    let radius = CGFloat(max(0.003, width / 2))
    for i in 0..<(points.count - 1) {
      let a = points[i]
      let b = points[i + 1]
      let length = simd_length(b - a)
      guard length > 0.001 else { continue }
      let dir = (b - a) / length
      let dash: Float = 0.15
      let gap: Float = 0.1
      var pieces: [(Float, Float)] = []
      if dashed {
        var s: Float = 0
        while s < length {
          pieces.append((s, min(length, s + dash)))
          s += dash + gap
        }
      } else {
        pieces = [(0, length)]
      }
      for (s, e) in pieces {
        let cylinder = SCNCylinder(radius: radius, height: CGFloat(e - s))
        cylinder.radialSegmentCount = 8
        cylinder.materials = [material]
        let node = SCNNode(geometry: cylinder)
        node.simdPosition = a + dir * ((s + e) / 2)
        node.simdOrientation = simd_quatf(from: SIMD3<Float>(0, 1, 0), to: dir)
        node.renderingOrder = 20
        nodes.append(node)
      }
    }
    return nodes
  }

  private static func color(_ hex: String) -> UIColor {
    var s = hex.trimmingCharacters(in: .whitespacesAndNewlines)
    if s.hasPrefix("#") { s.removeFirst() }
    guard s.count == 6, let v = UInt32(s, radix: 16) else { return .white }
    return UIColor(
      red: CGFloat((v >> 16) & 0xff) / 255,
      green: CGFloat((v >> 8) & 0xff) / 255,
      blue: CGFloat(v & 0xff) / 255,
      alpha: 1
    )
  }

  // MARK: Aim

  /// LiDAR (iPhone Pro, iPad Pro): an estimated plane is then measured depth.
  private static let lidar = ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh)

  /// Where the centre of the screen meets the ground: a hit on a found plane
  /// if there is one, else ARKit's estimate, and (localHit) a hit on the plane
  /// found right there. The ray comes back too, so JS can meet the main
  /// ground's level when there is no local hit.
  func aim() -> [String: Any] {
    var result: [String: Any] = [:]
    let center = CGPoint(x: bounds.midX, y: bounds.midY)
    if let query = sceneView.raycastQuery(from: center, allowing: .existingPlaneInfinite, alignment: .horizontal) {
      result["origin"] = SightlineArView.array(query.origin)
      result["direction"] = SightlineArView.array(query.direction)
      if let hit = sceneView.session.raycast(query).first {
        result["hit"] = SightlineArView.array(hit.worldTransform.columns.3)
      }
    }
    // The plane found right where the circle is, not one found elsewhere and
    // stretched to infinity: a table top or a step anywhere in the yard is hit
    // first by the infinite query above, and from across the yard a little
    // height error moves the point a long way (2026-12-10).
    if let query = sceneView.raycastQuery(from: center, allowing: .existingPlaneGeometry, alignment: .horizontal),
      let hit = sceneView.session.raycast(query).first {
      result["localHit"] = SightlineArView.array(hit.worldTransform.columns.3)
    } else if SightlineArView.lidar,
      let query = sceneView.raycastQuery(from: center, allowing: .estimatedPlane, alignment: .horizontal),
      let hit = sceneView.session.raycast(query).first {
      // With LiDAR an estimated plane comes from measured depth: the surface
      // itself, where it is.
      result["localHit"] = SightlineArView.array(hit.worldTransform.columns.3)
    }
    // A wall found right where the circle is (the house, a jamb): the ray
    // meets it before the ground when the circle is on its foot.
    if let query = sceneView.raycastQuery(from: center, allowing: .existingPlaneGeometry, alignment: .vertical),
      let hit = sceneView.session.raycast(query).first {
      result["wallHit"] = SightlineArView.array(hit.worldTransform.columns.3)
    }
    // ARKit's own estimate of the ground right where the circle is, from the
    // points it tracks there: its height, where no plane has been found yet,
    // is the local ground's rather than the biggest plane's.
    if let query = sceneView.raycastQuery(from: center, allowing: .estimatedPlane, alignment: .horizontal),
      let hit = sceneView.session.raycast(query).first {
      result["estHit"] = SightlineArView.array(hit.worldTransform.columns.3)
    }
    // The LiDAR mesh right where the circle is: the measured surface, whatever
    // it is (lawn, slab, wall, the eave's underside), with which way it faces
    // (meshUp: 1 the ground, 0 a wall, -1 an underside). utils/arCapture
    // groundPoint decides what to do with it.
    if SightlineArMesh.supported,
      let query = sceneView.raycastQuery(from: center, allowing: .estimatedPlane, alignment: .any),
      let hit = mesh.raycast(origin: query.origin, direction: query.direction) {
      result["meshHit"] = SightlineArView.array(hit.point)
      result["meshUp"] = Double(hit.normal.y)
    }
    if result["hit"] == nil,
      let query = sceneView.raycastQuery(from: center, allowing: .estimatedPlane, alignment: .horizontal) {
      if result["origin"] == nil {
        result["origin"] = SightlineArView.array(query.origin)
        result["direction"] = SightlineArView.array(query.direction)
      }
      if let hit = sceneView.session.raycast(query).first {
        result["hit"] = SightlineArView.array(hit.worldTransform.columns.3)
        result["estimated"] = true
      }
    }
    return result
  }

  // MARK: Status

  // MARK: Pinned points

  /// Replaces the pinned points with `points` (world metres).
  func pin(_ points: [[Double]]) {
    for id in pinIds {
      if let a = sceneView.session.currentFrame?.anchors.first(where: { $0.identifier == id }) {
        sceneView.session.remove(anchor: a)
      }
    }
    clearPins()
    for p in points where p.count >= 3 {
      var m = matrix_identity_float4x4
      m.columns.3 = SIMD4<Float>(Float(p[0]), Float(p[1]), Float(p[2]), 1)
      let a = ARAnchor(name: "sightline.pin", transform: m)
      sceneView.session.add(anchor: a)
      pinIds.append(a.identifier)
      let at = SIMD3<Float>(m.columns.3.x, m.columns.3.y, m.columns.3.z)
      pinAt[a.identifier] = at
      pinSent.append(at)
    }
  }

  private func clearPins() {
    pinIds.removeAll()
    pinAt.removeAll()
    pinSent.removeAll()
  }

  func session(_ session: ARSession, didAdd anchors: [ARAnchor]) {
    for case let m as ARMeshAnchor in anchors { mesh.update(m) }
  }

  func session(_ session: ARSession, didRemove anchors: [ARAnchor]) {
    for case let m as ARMeshAnchor in anchors { mesh.remove(m.identifier) }
  }

  func session(_ session: ARSession, didUpdate anchors: [ARAnchor]) {
    for case let m as ARMeshAnchor in anchors { mesh.update(m) }
    guard !pinIds.isEmpty else { return }
    var touched = false
    for a in anchors where pinAt[a.identifier] != nil {
      let c = a.transform.columns.3
      pinAt[a.identifier] = SIMD3<Float>(c.x, c.y, c.z)
      touched = true
    }
    guard touched else { return }
    let now = pinIds.compactMap { pinAt[$0] }
    guard now.count == pinSent.count else { return }
    // Half a centimetre: below that it is noise, and every report redraws the room.
    guard zip(now, pinSent).contains(where: { simd_distance($0, $1) > 0.005 }) else { return }
    pinSent = now
    onPins(["points": now.map { SightlineArView.array($0) }])
  }

  func session(_ session: ARSession, didUpdate frame: ARFrame) {
    let now = frame.timestamp
    poses.append((now, frame.camera.transform))
    poses.removeAll { now - $0.t > 0.6 }
    // Every frame, so a quick relocalize is not missed between statuses.
    if mapState == "searching" {
      switch frame.camera.trackingState {
      case .limited(.relocalizing):
        sawRelocalizing = true
      case .normal:
        normalSinceLoad += 1
        // ARKit reports relocalizing until it knows the place; tracking that
        // is normal after it (or for a good second straight) is on the map.
        if sawRelocalizing || normalSinceLoad > 90 { mapState = "found" }
      default:
        break
      }
    }
    guard now - lastStatusAt > 0.12 else { return }
    lastStatusAt = now

    var status: [String: Any] = [:]
    switch frame.camera.trackingState {
    case .normal:
      status["tracking"] = "normal"
    case .notAvailable:
      status["tracking"] = "notAvailable"
    case .limited(let reason):
      status["tracking"] = "limited"
      switch reason {
      case .initializing: status["reason"] = "initializing"
      case .excessiveMotion: status["reason"] = "excessiveMotion"
      case .insufficientFeatures: status["reason"] = "insufficientFeatures"
      case .relocalizing: status["reason"] = "relocalizing"
      @unknown default: status["reason"] = "other"
      }
    }

    // The ground: the biggest horizontal plane found so far.
    var best: (area: Float, y: Float)? = nil
    var planes = 0
    for anchor in frame.anchors {
      guard let plane = anchor as? ARPlaneAnchor, plane.alignment == .horizontal else { continue }
      planes += 1
      let size = planeSize(plane)
      let area = Float(size.width * size.height)
      let y = (plane.transform * SIMD4<Float>(plane.center, 1)).y
      if best == nil || area > best!.area {
        best = (area, y)
      }
    }
    status["planes"] = planes
    if let best {
      status["groundY"] = Double(best.y)
      status["groundArea"] = Double(best.area)
    }

    let cam = frame.camera.transform
    status["position"] = SightlineArView.array(cam.columns.3)
    let forward = -SIMD3<Float>(cam.columns.2.x, cam.columns.2.y, cam.columns.2.z)
    status["forward"] = [Double(forward.x), Double(forward.y), Double(forward.z)]

    let aimed = aim()
    if let hit = aimed["hit"] { status["aim"] = hit }
    if let local = aimed["localHit"] { status["localAim"] = local }
    if let wall = aimed["wallHit"] { status["wallAim"] = wall }
    if let est = aimed["estHit"] { status["estAim"] = est }
    if let m = aimed["meshHit"] { status["meshAim"] = m }
    if let u = aimed["meshUp"] { status["meshUp"] = u }
    if let o = aimed["origin"], let d = aimed["direction"] {
      status["rayOrigin"] = o
      status["rayDirection"] = d
    }

    status["inView"] = shapesInView(frame)
    status["steady"] = isSteady()
    status["mapping"] = SightlineArView.mappingName(frame.worldMappingStatus)
    status["map"] = mapState
    onStatus(status)
  }

  func session(_ session: ARSession, didFailWithError error: Error) {
    running = false
    onError(["code": "session", "message": error.localizedDescription])
  }

  private func interfaceOrientation() -> UIInterfaceOrientation {
    return window?.windowScene?.interfaceOrientation ?? .landscapeRight
  }

  /// True when every drawn point is on screen (with a small margin) and in
  /// front of the camera. False with nothing drawn.
  private func shapesInView(_ frame: ARFrame) -> Bool {
    guard !shapePoints.isEmpty, bounds.width > 0 else { return false }
    let inverse = simd_inverse(frame.camera.transform)
    let orientation = interfaceOrientation()
    let margin: CGFloat = 0.03
    let box = bounds.insetBy(dx: bounds.width * margin, dy: bounds.height * margin)
    for p in shapePoints {
      let local = inverse * SIMD4<Float>(p, 1)
      if local.z > -0.05 { return false }
      let screen = frame.camera.projectPoint(p, orientation: orientation, viewportSize: bounds.size)
      if !box.contains(screen) { return false }
    }
    return true
  }

  /// Held steady: under 2 cm and 1.5° of movement over the last ~0.6 s.
  private func isSteady() -> Bool {
    guard let first = poses.first, let last = poses.last, last.t - first.t > 0.4 else { return false }
    for pose in poses {
      let move = simd_distance(
        SIMD3<Float>(pose.m.columns.3.x, pose.m.columns.3.y, pose.m.columns.3.z),
        SIMD3<Float>(last.m.columns.3.x, last.m.columns.3.y, last.m.columns.3.z)
      )
      if move > 0.02 { return false }
      let a = SIMD3<Float>(pose.m.columns.2.x, pose.m.columns.2.y, pose.m.columns.2.z)
      let b = SIMD3<Float>(last.m.columns.2.x, last.m.columns.2.y, last.m.columns.2.z)
      if acos(max(-1, min(1, simd_dot(simd_normalize(a), simd_normalize(b))))) > 1.5 * .pi / 180 {
        return false
      }
    }
    return true
  }

  // MARK: Capture

  /// The photo, upright, without anything drawn on it, plus the pose and lens
  /// of the frame it came from (utils/arCapture.ts ArCameraInfo).
  func capture(promise: Promise) {
    guard !capturing else {
      promise.reject("E_BUSY", "Already taking a photo")
      return
    }
    capturing = true
    let orientation = interfaceOrientation()
    let finish: (ARFrame?) -> Void = { [weak self] highRes in
      guard let self else { return }
      guard let frame = highRes ?? self.sceneView.session.currentFrame else {
        self.capturing = false
        promise.reject("E_NO_FRAME", "The camera isn't ready yet")
        return
      }
      let camera = frame.camera
      let transform = camera.transform
      let intrinsics = camera.intrinsics
      let resolution = camera.imageResolution
      let buffer = frame.capturedImage
      DispatchQueue.global(qos: .userInitiated).async {
        let result = SightlineArView.writePhoto(
          buffer: buffer, transform: transform, intrinsics: intrinsics,
          resolution: resolution, orientation: orientation
        )
        DispatchQueue.main.async {
          self.capturing = false
          switch result {
          case .success(let info):
            promise.resolve(info)
          case .failure(let error):
            promise.reject("E_CAPTURE", error.localizedDescription)
          }
        }
      }
    }
    if #available(iOS 16.0, *) {
      sceneView.session.captureHighResolutionFrame { frame, _ in
        DispatchQueue.main.async { finish(frame) }
      }
    } else {
      finish(nil)
    }
  }

  private struct CaptureError: LocalizedError {
    let errorDescription: String?
  }

  private static func writePhoto(
    buffer: CVPixelBuffer,
    transform: simd_float4x4,
    intrinsics: simd_float3x3,
    resolution: CGSize,
    orientation: UIInterfaceOrientation
  ) -> Result<[String: Any], Error> {
    let sensorWidth = CVPixelBufferGetWidth(buffer)
    let sensorHeight = CVPixelBufferGetHeight(buffer)
    // The lens is given for camera.imageResolution; scale it to this buffer.
    let k = resolution.width > 0 ? Double(sensorWidth) / Double(resolution.width) : 1

    // How the sensor image (always landscape-right) is turned to stand upright.
    let turn: CGImagePropertyOrientation
    let turnName: String
    switch orientation {
    case .portrait:
      turn = .right
      turnName = "right"
    case .portraitUpsideDown:
      turn = .left
      turnName = "left"
    case .landscapeLeft:
      turn = .down
      turnName = "down"
    default:
      turn = .up
      turnName = "up"
    }

    var image = CIImage(cvPixelBuffer: buffer).oriented(turn)
    image = image.transformed(by: CGAffineTransform(translationX: -image.extent.origin.x, y: -image.extent.origin.y))
    let context = CIContext()
    guard let space = CGColorSpace(name: CGColorSpace.sRGB),
      let data = context.jpegRepresentation(
        of: image, colorSpace: space,
        options: [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: 0.9]
      )
    else {
      return .failure(CaptureError(errorDescription: "Couldn't save the photo"))
    }
    let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("sightline-ar", isDirectory: true)
    do {
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
      let file = dir.appendingPathComponent("\(UUID().uuidString).jpg")
      try data.write(to: file)
      var columns: [Double] = []
      for c in [transform.columns.0, transform.columns.1, transform.columns.2, transform.columns.3] {
        columns.append(contentsOf: [Double(c.x), Double(c.y), Double(c.z), Double(c.w)])
      }
      return .success([
        "uri": file.absoluteString,
        "width": Int(image.extent.width),
        "height": Int(image.extent.height),
        "transform": columns,
        // simd_float3x3 is column-major: [0][0] fx, [1][1] fy, [2][0] cx, [2][1] cy.
        "fx": Double(intrinsics.columns.0.x) * k,
        "fy": Double(intrinsics.columns.1.y) * k,
        "cx": Double(intrinsics.columns.2.x) * k,
        "cy": Double(intrinsics.columns.2.y) * k,
        "sensorWidth": sensorWidth,
        "sensorHeight": sensorHeight,
        "orientation": turnName,
      ])
    } catch {
      return .failure(error)
    }
  }

  private static func array(_ v: SIMD3<Float>) -> [Double] {
    return [Double(v.x), Double(v.y), Double(v.z)]
  }

  private static func array(_ v: SIMD4<Float>) -> [Double] {
    return [Double(v.x), Double(v.y), Double(v.z)]
  }
}

/// Saved places, one file per design: Application Support/sightline-ar/maps/
/// <key>.arworldmap, kept out of backups (a map can run to tens of MB and is
/// only good in that yard), and dropped after three weeks.
enum SightlineArMaps {
  private static let maxAge: TimeInterval = 21 * 24 * 3600
  private static let maxCount = 24

  private static func directory() -> URL? {
    let fm = FileManager.default
    guard let base = try? fm.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    else { return nil }
    var dir = base.appendingPathComponent("sightline-ar/maps", isDirectory: true)
    do {
      try fm.createDirectory(at: dir, withIntermediateDirectories: true)
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try? dir.setResourceValues(values)
    } catch {
      return nil
    }
    return dir
  }

  /// The key as a file name: letters, digits, - and _ only.
  static func url(_ key: String) -> URL? {
    let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")
    var name = ""
    for scalar in key.unicodeScalars where allowed.contains(scalar) {
      name.unicodeScalars.append(scalar)
    }
    name = String(name.prefix(96))
    guard !name.isEmpty, let dir = directory() else { return nil }
    return dir.appendingPathComponent(name + ".arworldmap")
  }

  static func exists(_ key: String) -> Bool {
    guard let url = url(key) else { return false }
    return FileManager.default.fileExists(atPath: url.path)
  }

  static func delete(_ key: String) {
    guard let url = url(key) else { return }
    try? FileManager.default.removeItem(at: url)
  }

  /// Drops maps older than three weeks, and the oldest past the last 24.
  static func prune(keeping current: URL) {
    let fm = FileManager.default
    guard let dir = directory(),
      let files = try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey])
    else { return }
    let dated = files.map { url -> (URL, Date) in
      let date = (try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
      return (url, date)
    }.sorted { $0.1 > $1.1 }
    let now = Date()
    for (i, (url, date)) in dated.enumerated() where url != current {
      if now.timeIntervalSince(date) > maxAge || i >= maxCount {
        try? fm.removeItem(at: url)
      }
    }
  }
}
