import ARKit
import SceneKit

/// The LiDAR scene mesh (iPhone Pro, iPad Pro): what the device has actually
/// measured of the yard, the house wall and the eave, as triangles.
///
/// Two uses. A ray from the aiming circle meets the REAL surface there
/// (`raycast`), so a point lands on the lawn, slab or wall where it really is
/// rather than on a flat plane ARKit fitted nearby. And the mesh is drawn as a
/// light wire grid over everything scanned (`geometry`), so the rep can see
/// what the device has measured.
///
/// Copies of each anchor's vertices and faces are kept here because the
/// anchor's Metal buffers belong to ARKit and change under us; every read and
/// write goes through the lock (anchors arrive on the session queue, aims come
/// from the main queue).
final class SightlineArMesh {
  static let supported = ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh)

  private struct Piece {
    var transform: simd_float4x4
    var inverse: simd_float4x4
    var vertices: [SIMD3<Float>]
    var faces: [UInt32]
    var lo: SIMD3<Float>
    var hi: SIMD3<Float>
  }

  private let lock = NSLock()
  private var pieces: [UUID: Piece] = [:]

  func update(_ anchor: ARMeshAnchor) {
    let g = anchor.geometry
    var vertices: [SIMD3<Float>] = []
    vertices.reserveCapacity(g.vertices.count)
    let vb = g.vertices.buffer.contents()
    for i in 0..<g.vertices.count {
      let p = vb.advanced(by: g.vertices.offset + i * g.vertices.stride).assumingMemoryBound(to: Float.self)
      vertices.append(SIMD3<Float>(p[0], p[1], p[2]))
    }
    var faces: [UInt32] = []
    let n = g.faces.count * g.faces.indexCountPerPrimitive
    faces.reserveCapacity(n)
    let fb = g.faces.buffer.contents()
    if g.faces.bytesPerIndex == 4 {
      let f = fb.assumingMemoryBound(to: UInt32.self)
      for i in 0..<n { faces.append(f[i]) }
    } else {
      let f = fb.assumingMemoryBound(to: UInt16.self)
      for i in 0..<n { faces.append(UInt32(f[i])) }
    }
    // World bounds, so a ray skips the pieces it cannot meet.
    var lo = SIMD3<Float>(repeating: .greatestFiniteMagnitude)
    var hi = SIMD3<Float>(repeating: -.greatestFiniteMagnitude)
    let m = anchor.transform
    for v in vertices {
      let w = m * SIMD4<Float>(v, 1)
      let p = SIMD3<Float>(w.x, w.y, w.z)
      lo = simd_min(lo, p)
      hi = simd_max(hi, p)
    }
    let piece = Piece(transform: m, inverse: simd_inverse(m), vertices: vertices, faces: faces, lo: lo, hi: hi)
    lock.lock()
    pieces[anchor.identifier] = piece
    lock.unlock()
  }

  func remove(_ id: UUID) {
    lock.lock()
    pieces.removeValue(forKey: id)
    lock.unlock()
  }

  func clear() {
    lock.lock()
    pieces.removeAll()
    lock.unlock()
  }

  /// The nearest place the ray meets the mesh, and that triangle's normal
  /// (world, facing back toward the ray). Nil past `maxDistance` metres.
  func raycast(origin: SIMD3<Float>, direction: SIMD3<Float>, maxDistance: Float = 30)
    -> (point: SIMD3<Float>, normal: SIMD3<Float>)?
  {
    let d = simd_normalize(direction)
    lock.lock()
    let all = Array(pieces.values)
    lock.unlock()
    var best: Float = maxDistance
    var bestNormal: SIMD3<Float>? = nil
    for piece in all {
      guard SightlineArMesh.slab(origin, d, piece.lo, piece.hi, best) else { continue }
      // Into the piece's own frame: a rigid transform, so distances along the
      // ray are the same in both.
      let o4 = piece.inverse * SIMD4<Float>(origin, 1)
      let d4 = piece.inverse * SIMD4<Float>(d, 0)
      let o = SIMD3<Float>(o4.x, o4.y, o4.z)
      let dl = SIMD3<Float>(d4.x, d4.y, d4.z)
      let v = piece.vertices
      var i = 0
      while i + 2 < piece.faces.count {
        let a = v[Int(piece.faces[i])], b = v[Int(piece.faces[i + 1])], c = v[Int(piece.faces[i + 2])]
        i += 3
        // Moller-Trumbore.
        let e1 = b - a, e2 = c - a
        let p = simd_cross(dl, e2)
        let det = simd_dot(e1, p)
        if abs(det) < 1e-8 { continue }
        let inv = 1 / det
        let s = o - a
        let u = simd_dot(s, p) * inv
        if u < 0 || u > 1 { continue }
        let q = simd_cross(s, e1)
        let w = simd_dot(dl, q) * inv
        if w < 0 || u + w > 1 { continue }
        let t = simd_dot(e2, q) * inv
        if t > 0.05 && t < best {
          best = t
          let nl = simd_normalize(simd_cross(e1, e2))
          let nw4 = piece.transform * SIMD4<Float>(nl, 0)
          var nw = SIMD3<Float>(nw4.x, nw4.y, nw4.z)
          if simd_dot(nw, d) > 0 { nw = -nw }
          bestNormal = nw
        }
      }
    }
    guard let n = bestNormal else { return nil }
    return (origin + d * best, n)
  }

  /// Ray against an axis-aligned box, nearer than `limit`.
  private static func slab(_ o: SIMD3<Float>, _ d: SIMD3<Float>, _ lo: SIMD3<Float>, _ hi: SIMD3<Float>, _ limit: Float) -> Bool {
    var tmin: Float = 0, tmax: Float = limit
    for k in 0..<3 {
      if abs(d[k]) < 1e-9 {
        if o[k] < lo[k] || o[k] > hi[k] { return false }
        continue
      }
      var t0 = (lo[k] - o[k]) / d[k], t1 = (hi[k] - o[k]) / d[k]
      if t0 > t1 { swap(&t0, &t1) }
      tmin = max(tmin, t0)
      tmax = min(tmax, t1)
      if tmin > tmax { return false }
    }
    return true
  }

  /// The anchor's mesh as a SceneKit wireframe, in the anchor's own frame.
  static func geometry(_ anchor: ARMeshAnchor) -> SCNGeometry {
    let g = anchor.geometry
    let source = SCNGeometrySource(
      buffer: g.vertices.buffer, vertexFormat: g.vertices.format, semantic: .vertex,
      vertexCount: g.vertices.count, dataOffset: g.vertices.offset, dataStride: g.vertices.stride
    )
    let bytes = g.faces.count * g.faces.indexCountPerPrimitive * g.faces.bytesPerIndex
    let element = SCNGeometryElement(
      data: Data(bytes: g.faces.buffer.contents(), count: bytes), primitiveType: .triangles,
      primitiveCount: g.faces.count, bytesPerIndex: g.faces.bytesPerIndex
    )
    let geometry = SCNGeometry(sources: [source], elements: [element])
    let material = SCNMaterial()
    material.diffuse.contents = UIColor(white: 1, alpha: 0.35)
    material.fillMode = .lines
    material.lightingModel = .constant
    material.isDoubleSided = true
    material.writesToDepthBuffer = false
    geometry.firstMaterial = material
    return geometry
  }
}
