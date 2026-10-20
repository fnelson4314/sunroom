import BlockedNote from "@/components/ui/BlockedNote";
import { useIsPhone } from "@/hooks/useIsPhone";
import SceneViewer from "@/components/SceneViewer";
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { StickyFooter } from "@/components/ui/Layout";
import { SkeletonBlock } from "@/components/ui/Skeleton";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize, LineHeight, leading } from "@/constants/Typography";
import { useDesignSession } from "@/contexts/DesignSession";
import { isNetworkError } from "@/services/offlineQueue";
import {
  previewComposite,
  photoUploadName,
  uploadHousePhoto,
  type PreviewFit,
  type SceneConfig,
} from "@/services/api";
import { confirmLeave } from "@/utils/confirm";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Image, Platform, ScrollView, StyleSheet, Text, View } from "react-native";

// Module scope so they survive this screen unmounting: Preview → Back to the
// configurator → Preview again with nothing composite-affecting changed reuses
// the render instead of hitting the 3D renderer (and re-uploading) again. The
// key is the exact payload, so ANY change that would alter the composite misses.
let compositeCache: {
  key: string;
  url: string;
  photoUrl: string;
  fit: PreviewFit | null;
} | null = null;
let photoCache: { uri: string; url: string } | null = null;

/**
 * Pre-generation check: renders the 3D composite ONLY (no AI, no credits) so the
 * salesperson and customer can confirm the configured structure sits correctly
 * on the house before spending a generation.
 *
 * Back returns to the still-mounted configurator, so every configuration value
 * survives untouched — this screen owns no config state of its own and passes
 * the exact params it received straight through to /generate.
 */
export default function PreviewScreen() {
  // Phone: the long labels truncated to "Ed..." and "Looks right, gene...".
  const phone = useIsPhone();
  const params = useLocalSearchParams<Record<string, string>>();
  // view=3d: the OTHER free check. Same screen, because it already owns the
  // photo upload, the param -> config mapping and the viewer — the only
  // difference is that the Puppeteer composite is never asked for, which is
  // what makes it the quick look. Closing the viewer goes straight back to the
  // configurator, so this screen is only ever seen while it loads or if it
  // fails.
  const only3d = params.view === "3d";
  // Engineering refusals ride in from the configurator: the preview is free to
  // look at, Generate is not. A missing or bad param blocks nothing.
  const engBlocked: string[] = (() => {
    try {
      const v = JSON.parse(params.engBlocked || "[]");
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  })();
  const { lastRender, photoUri } = useDesignSession();
  const [compositeUrl, setCompositeUrl] = useState<string | null>(null);
  const [fit, setFit] = useState<PreviewFit | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // The 3D viewer's scene is solved from the SAME fields the composite was
  // built from, so it is kept as it was SENT rather than rebuilt from params —
  // rebuilding is how the two would drift into showing different structures.
  const [viewer, setViewer] = useState(false);
  const [viewerConfig, setViewerConfig] = useState<SceneConfig | null>(null);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      setError(null);
      setCompositeUrl(null);

      // Everything the composite depends on except the uploaded photo URL
      // (derived from photoUri, which is keyed in below).
      const config = {
        box_x1: parseFloat(params.box_x1),
        box_y1: parseFloat(params.box_y1),
        box_x2: parseFloat(params.box_x2),
        box_y2: parseFloat(params.box_y2),
        wall_data: params.wallData || "",
        wall_system: params.wallSystem || "",
        roof_style: params.roofStyle || "",
        wall_color: params.wallColor || "white",
        mount_height: params.mountHeight || "",
        projection_distance: params.projectionDistance || "",
        include_gable_wings: params.includeGableWings !== "false",
        wall_combo: params.wallCombo || null,
        // Roof-only carries its footprint here, not in wall_data (it has none).
        roof_only_sub_style: params.roofOnlySubStyle || null,
        roof_only_width_in: params.roofOnlyWidthIn || "",
        roof_only_depth_in: params.roofOnlyDepthIn || "",
        roof_only_wall_height_in: params.roofOnlyWallHeightIn || "",
        roof_only_opts: (params.roofOnlyOpts as string) || "",
        wall_corners: params.wall_corners || "",
        screen_options: params.screenOptions || "",
      };
      const key = JSON.stringify({ photoUri, ...config });

      // Nothing that affects the composite changed → show the one we already
      // rendered. "Try again" (attempt > 0) always re-renders.
      if (attempt === 0 && compositeCache?.key === key) {
        setPhotoUrl(compositeCache.photoUrl);
        // The cached branch skips the request, so the viewer's config has to
        // be seeded here too — otherwise coming BACK to a cached preview shows
        // the composite with a Rotate button that opens nothing.
        setViewerConfig({ house_photo_url: compositeCache.photoUrl, ...config });
        if (only3d) {
          setViewer(true);
          return;
        }
        setFit(compositeCache.fit);
        setCompositeUrl(compositeCache.url);
        return;
      }

      try {
        const url =
          (photoCache?.uri === photoUri ? photoCache.url : "") ||
          (await uploadHousePhoto(photoUri, photoUploadName("preview")));
        photoCache = { uri: photoUri, url };
        if (!cancelled) setPhotoUrl(url);

        const sent = { house_photo_url: url, ...config };
        // The viewer solves its own scene from this config, so on the 3D route
        // there is no composite to render and nothing to wait for. The photo is
        // still needed: the camera solve is in photo pixels.
        if (only3d) {
          if (!cancelled) {
            setViewerConfig(sent);
            setViewer(true);
          }
          return;
        }
        const composite = await previewComposite(sent);
        if (!cancelled) setViewerConfig(sent);
        compositeCache = {
          key,
          url: composite.url,
          photoUrl: url,
          fit: composite.fit,
        };
        if (!cancelled) {
          setFit(composite.fit);
          setCompositeUrl(composite.url);
        }
      } catch (e: any) {
        if (cancelled) return;
        // The composite is drawn by the 3D renderer on the server, so with no
        // signal there is simply no preview to show. Say that plainly instead
        // of an error the rep can only stare at: Generate still works from here
        // (it parks the render for later) and so does the quote.
        // Both of these park the design and let Generate carry on, but they
        // are NOT the same thing and must not read as the same thing. A 5xx
        // means the server ANSWERED and failed: the rep has signal, and
        // "No signal" sends them to check their phone's bars while the real
        // fault is ours. That is what hid a renderer crash for a whole session
        // on 2026-09-16 — every preview returned 502 and the screen said the
        // driveway had no service. Same rule as 401 vs 503 in services/api.ts.
        const answered = !!e?.response;
        setOffline(isNetworkError(e));
        setError(
          isNetworkError(e)
            ? answered
              ? "The preview service is having trouble right now — this is not your connection."
              : "No signal, so the 3D preview can't be drawn here."
            : (e?.response?.data?.detail ??
              e?.message ??
              "Could not build the preview"),
        );
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // Two different ways a capture goes wrong, both invisible in the composite:
  //
  //   1. The footprint disagrees with the markers — no camera can align the box,
  //      so the solver rolls it and the whole render leans.
  //   2. The two TOP markers disagree with each other. The three ground markers
  //      are height-independent, so they still fit perfectly while the tops pull
  //      in opposite directions; the solver splits the difference and the box
  //      TWISTS. Tell-tale: a low ground error next to a high mean, and a solved
  //      wall height nothing like the configured one (the solver ignores the
  //      typed height on purpose — the clicked points place the corners).
  //
  // Case 2 is the one that looks like a mystery: the numbers are all correct and
  // the picture is still crooked. It reads as a config bug for as long as nobody
  // is told the markers are the problem.
  const fitWarning = (() => {
    if (!fit) return null;
    const { configuredFt: c, drawnFt: d, configuredHeightFt: ch } = fit;
    const heightOff = Math.abs(fit.solvedHeightFt - ch);
    const topsDisagree =
      ch > 0 &&
      (heightOff > Math.max(1.5, ch * 0.2) ||
        fit.reprojErr > fit.groundErr * 3);

    if (topsDisagree) {
      return (
        `The plotted TOP points imply a ${fit.solvedHeightFt}ft wall, but this ` +
        `room is configured at ${ch}ft. The ground points fit ` +
        `(${fit.groundErr}px) while the overall fit is ${fit.reprojErr}px. The ` +
        `two top corners disagree with each other, so the structure twists. ` +
        `Re-plot the two top points.`
      );
    }
    if (fit.reprojErr > 30) {
      const refitted = c.side !== d.side || c.front !== d.front;
      return (
        `Configured ${c.front}ft x ${c.side}ft (${fit.reprojErr}px off the markers). ` +
        (refitted
          ? `Drawn at ${d.front}ft x ${d.side}ft to fit the photo. `
          : "") +
        "Re-check the wall dimensions, or re-plot the points on the photo."
      );
    }
    return null;
  })();

  // This is the step that actually spends AI credits, so the "replaces your
  // existing render" confirmation lives here rather than back on the
  // configurator (getting to this screen is free).
  // Each push MOUNTS a generate screen, and that screen's first act is to
  // insert the session row this design hangs on — so two taps in the same
  // second are two rows, identical, a second apart. Sync, so a ref is the whole
  // guard: it survives this screen staying mounted under the pushed one, which
  // a state flag would too but only after a render nobody waits for.
  const pushedRef = useRef(false);
  // Re-arm on the way back: generate's Cancel returns here, and a button that
  // stays dead after that is a worse bug than the one this guards.
  useFocusEffect(
    useCallback(() => {
      pushedRef.current = false;
    }, []),
  );

  const goGenerate = () => {
    const push = () => {
      if (pushedRef.current) return;
      pushedRef.current = true;
      router.push({
        pathname: "/generate",
        // Pass the already-uploaded photo so generate doesn't upload it twice.
        params: { ...params, uploadedPhotoUrl: photoUrl },
      });
    };
    if (lastRender && lastRender.renderUrls.length > 0) {
      confirmLeave(
        "This replaces your current design render. Generate now?",
        push,
        { title: "Regenerate design?", confirmText: "Generate" },
      );
      return;
    }
    push();
  };

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>
          {only3d ? "3D view" : "Check the design on the photo"}
        </Text>
        <Text style={styles.hint}>
          {only3d
            ? "Spin the structure, see the wall the camera cannot, and step inside. Nothing here is drawn onto the photo."
            : "This is the exact structure that will be rendered. Check the walls, panels, doors and roof line against the house."}
        </Text>

        {!compositeUrl && !error && (
          <View style={styles.placeholderWrap}>
            {/* A placeholder in the shape and ratio of the composite that is
                coming, so the layout does not jump when it lands. */}
            <SkeletonBlock width="100%" height="100%" radius={Radius.md} />
            <View style={styles.placeholderLabel}>
              <Text style={styles.placeholderText}>
                {only3d ? "Opening the 3D view..." : "Building 3D preview..."}
              </Text>
            </View>
          </View>
        )}

        {error && (
          <View style={styles.placeholder}>
            <Icon
              name={offline ? "cloud-off" : "alert-triangle"}
              size="xl"
              color={offline ? Colors.text.tertiary : Colors.status.failed}
            />
            <Text style={styles.errorText}>{error}</Text>
            {offline ? (
              <Text style={styles.errorText}>
                Carry on: Generate below saves the design and renders it as soon
                as it can.
              </Text>
            ) : null}
            <Button
              label="Try again"
              icon="refresh-cw"
              variant="secondary"
              onPress={() => setAttempt((a) => a + 1)}
            />
          </View>
        )}

        {compositeUrl && (
          <>
            <Image
              source={{ uri: compositeUrl }}
              style={styles.image}
              resizeMode="contain"
            />
            {/* The composite shows the room from ONE place — wherever the rep
                stood — so the third wall and the inside can never appear in it.
                Web only: reps are on the web app, and a native build would need
                react-native-webview for a surface nobody is on yet. */}
            {Platform.OS === "web" && (
              <Button
                label="Rotate in 3D"
                icon="box"
                variant="secondary"
                onPress={() => setViewer(true)}
              />
            )}
          </>
        )}
      </ScrollView>

      <SceneViewer
        visible={viewer}
        config={viewerConfig}
        onClose={() => {
          setViewer(false);
          // On the 3D route this screen is just the host, so Done belongs back
          // in the configurator rather than on an empty preview.
          if (only3d) router.back();
        }}
      />

      <StickyFooter>
        {/* The generate button waits on the free 3D composite. Without a reason
            it reads as broken while the renderer is still working, and reads as
            broken FOREVER when the renderer failed - the error card is up the
            page and easy to scroll past on a phone. */}
        <BlockedNote
          reasons={[
            ...engBlocked,
            ...(compositeUrl || offline || only3d
              ? []
              : error
                ? ["The 3D preview failed - fix the error above, then retry"]
                : ["Waiting for the 3D preview to finish rendering"]),
          ]}
        />
        <View style={styles.footerRow}>
          <Button
            label={phone ? "Edit" : "Edit config"}
            icon="arrow-left"
            variant="secondary"
            size="lg"
            onPress={() => router.back()}
            style={styles.backButton}
          />
          {/* Offline this is the ONLY way forward, so it must not stay disabled
              behind a preview the server cannot draw. It parks the design and
              the render happens later; the button says so. */}
          <Button
            label={offline ? (phone ? "Render later" : "Save and render later") : phone ? "Generate" : "Looks right, generate"}
            iconRight="arrow-right"
            size="lg"
            onPress={goGenerate}
            disabled={engBlocked.length > 0 || (!compositeUrl && !offline && !only3d)}
            style={styles.generateButton}
          />
        </View>
      </StickyFooter>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  scroll: {
    padding: Space.lg,
    gap: Space.md,
    width: "100%",
    maxWidth: 920,
    alignSelf: "center",
  },
  title: {
    fontSize: FontSize.title,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  hint: {
    fontSize: FontSize.callout,
    color: Colors.text.secondary,
    lineHeight: leading(FontSize.callout, LineHeight.body),
    marginBottom: Space.xs,
  },
  placeholderWrap: {
    width: "100%",
    maxWidth: 880,
    alignSelf: "center",
    aspectRatio: 4 / 3,
    justifyContent: "center",
  },
  placeholderLabel: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
  },
  placeholder: {
    minHeight: 260,
    alignItems: "center",
    justifyContent: "center",
    gap: Space.md,
    padding: Space.xl,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
  },
  placeholderText: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.tertiary,
  },
  warning: {
    gap: Space.xs,
    padding: Space.md,
    borderRadius: Radius.md,
    borderWidth: Hairline.base,
    borderColor: Colors.status.failed,
    backgroundColor: Colors.accentTint,
  },
  warningTitle: {
    fontSize: FontSize.callout,
    fontWeight: "700",
    color: Colors.status.failed,
  },
  warningText: {
    fontSize: FontSize.small,
    color: Colors.text.secondary,
    lineHeight: leading(FontSize.small, LineHeight.body),
  },
  errorText: {
    fontSize: FontSize.callout,
    color: Colors.text.secondary,
    textAlign: "center",
    maxWidth: 420,
    lineHeight: leading(FontSize.callout, LineHeight.body),
  },
  image: {
    // The composite is at most 1280x960 (prepare_and_mask caps the photo at 1280).
    // With a bare width:"100%" a desktop browser stretched it across the whole
    // window, a >3x upscale at 2x DPR, which is why the preview looked grainy
    // while the same file opened from the logs looked fine. 880 is the compromise:
    // 640 was legible but too small to check panel layout against the house.
    // Phones are narrower than this, so mobile is unaffected.
    //
    // A small SOURCE photo still limits this independently. One session's was
    // 512x384. The app does NOT downscale (camera and picker both use
    // quality: 0.9 with no width cap), so a low-res photo caps the composite AND
    // the render end to end, and displaying it bigger only magnifies that.
    width: "100%",
    maxWidth: 880,
    alignSelf: "center",
    aspectRatio: 4 / 3,
    borderRadius: Radius.md,
    borderWidth: Hairline.thin,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  footerRow: { flexDirection: "row", gap: Space.md },
  backButton: { flex: 1 },
  generateButton: { flex: 2 },
});
