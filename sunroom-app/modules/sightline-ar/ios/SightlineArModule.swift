import ARKit
import ExpoModulesCore

/// One thing for the AR view to draw, in ARKit world metres (utils/arCapture.ts ArShape).
struct ArShapeRecord: Record {
  @Field var kind: String = "line"
  @Field var points: [[Double]] = []
  @Field var color: String = "#ffffff"
  @Field var opacity: Double = 1
  @Field var width: Double = 0.02
  @Field var dashed: Bool = false
  /// An opaque fill (a panel, the roof): it hides what is behind it. Older
  /// JS that never sends it keeps every fill see-through.
  @Field var solid: Bool = false
  /// Moves with this part when its unit opens (ArMotionRecord.part).
  /// Builds from 2026-12-11 on.
  @Field var part: String = ""
}

/// A door leaf or window sash that opens on a tap (utils/arCapture.ts
/// ArMotion), in ARKit world metres. Builds from 2026-12-11 on.
struct ArMotionRecord: Record {
  @Field var part: String = ""
  /// A tap opens every part of its unit (a French door's two leaves).
  @Field var unit: String = ""
  /// "swing" (about world up through pivot, by angle) or "slide" (by travel).
  @Field var kind: String = "slide"
  @Field var pivot: [Double] = []
  @Field var angle: Double = 0
  @Field var travel: [Double] = []
}

public class SightlineArModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SightlineAr")

    // World tracking needs an A9 chip or newer: every iPhone and iPad that runs
    // the app's minimum iOS has it, but the check costs nothing.
    Function("isSupported") { () -> Bool in
      return ARWorldTrackingConfiguration.isSupported
    }

    // LiDAR (iPad Pro, iPhone Pro) finds the ground almost at once; the screen
    // words its "move side to side" prompt accordingly.
    Function("hasLidar") { () -> Bool in
      return ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh)
    }

    // What this build's native side can do. JS reaches builds made before a
    // feature through over-the-air updates, so it asks before using one:
    //   parts:    shapes carry `part`, and the `motions` prop moves them;
    //   tap:      the `tappable` prop and onTap; toggle(unit) opens a unit;
    //   worldMap: saveWorldMap / loadWorldMap, and status.mapping / status.map.
    //   pins:     pin(points) anchors the set points; onPins says where they are now.
    Function("features") { () -> [String] in
      return ["parts", "tap", "worldMap", "walls", "pins", "mesh"]
    }

    Function("hasWorldMap") { (key: String) -> Bool in
      return SightlineArMaps.exists(key)
    }

    Function("deleteWorldMap") { (key: String) in
      SightlineArMaps.delete(key)
    }

    View(SightlineArView.self) {
      Events("onStatus", "onError", "onTap", "onPins")

      Prop("active") { (view: SightlineArView, active: Bool?) in
        view.setActive(active ?? true)
      }

      Prop("showPlanes") { (view: SightlineArView, show: Bool?) in
        view.setShowPlanes(show ?? false)
      }

      Prop("shapes") { (view: SightlineArView, shapes: [ArShapeRecord]?) in
        view.setShapes(shapes ?? [])
      }

      Prop("motions") { (view: SightlineArView, motions: [ArMotionRecord]?) in
        view.setMotions(motions ?? [])
      }

      Prop("tappable") { (view: SightlineArView, on: Bool?) in
        view.setTappable(on ?? false)
      }

      AsyncFunction("aim") { (view: SightlineArView) -> [String: Any] in
        return view.aim()
      }.runOnQueue(.main)

      AsyncFunction("capture") { (view: SightlineArView, promise: Promise) in
        view.capture(promise: promise)
      }.runOnQueue(.main)

      AsyncFunction("pin") { (view: SightlineArView, points: [[Double]]) in
        view.pin(points)
      }.runOnQueue(.main)

      AsyncFunction("reset") { (view: SightlineArView) in
        view.resetSession()
      }.runOnQueue(.main)

      // Open a shut unit, or shut an open one, as the 3D view does on a tap.
      // False when it is already on the move or has nothing to open.
      AsyncFunction("toggle") { (view: SightlineArView, unit: String) -> Bool in
        return view.toggle(unit)
      }.runOnQueue(.main)

      AsyncFunction("saveWorldMap") { (view: SightlineArView, key: String, promise: Promise) in
        view.saveWorldMap(key, promise: promise)
      }.runOnQueue(.main)

      // True once the session is running on the saved map (it then reports
      // status.map "searching" until it recognises the place, then "found");
      // false when there is no saved map for the key.
      AsyncFunction("loadWorldMap") { (view: SightlineArView, key: String, promise: Promise) in
        view.loadWorldMap(key, promise: promise)
      }.runOnQueue(.main)
    }
  }
}
