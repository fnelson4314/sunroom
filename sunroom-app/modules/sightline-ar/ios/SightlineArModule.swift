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

    View(SightlineArView.self) {
      Events("onStatus", "onError")

      Prop("active") { (view: SightlineArView, active: Bool?) in
        view.setActive(active ?? true)
      }

      Prop("showPlanes") { (view: SightlineArView, show: Bool?) in
        view.setShowPlanes(show ?? false)
      }

      Prop("shapes") { (view: SightlineArView, shapes: [ArShapeRecord]?) in
        view.setShapes(shapes ?? [])
      }

      AsyncFunction("aim") { (view: SightlineArView) -> [String: Any] in
        return view.aim()
      }.runOnQueue(.main)

      AsyncFunction("capture") { (view: SightlineArView, promise: Promise) in
        view.capture(promise: promise)
      }.runOnQueue(.main)

      AsyncFunction("reset") { (view: SightlineArView) in
        view.resetSession()
      }.runOnQueue(.main)
    }
  }
}
