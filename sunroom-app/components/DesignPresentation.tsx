import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  PanResponder,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Button from "@/components/ui/Button";
import PhotoViewer from "@/components/PhotoViewer";
import { Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";

type Props = {
  renderUrls: string[];
  initialIndex: number;
  beforeUri: string;
  onClose: () => void;
};

/** Presentation owns only viewing state. Browsing never changes the quote or saved design. */
export default function DesignPresentation({
  renderUrls,
  initialIndex,
  beforeUri,
  onClose,
}: Props) {
  const [index, setIndex] = useState(
    Math.max(0, Math.min(initialIndex, renderUrls.length - 1)),
  );
  const [width, setWidth] = useState(0);
  const [zoomUri, setZoomUri] = useState<string | null>(null);
  const widthRef = useRef(0);
  const [fraction, setFraction] = useState(0);
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        if (widthRef.current > 0)
          setFraction(
            Math.max(
              0,
              Math.min(1, e.nativeEvent.locationX / widthRef.current),
            ),
          );
      },
      onPanResponderMove: (e) => {
        if (widthRef.current > 0)
          setFraction(
            Math.max(
              0,
              Math.min(1, e.nativeEvent.locationX / widthRef.current),
            ),
          );
      },
    }),
  ).current;
  const [retry, setRetry] = useState(0);
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const [loadedUri, setLoadedUri] = useState<string | null>(null);
  const uri = renderUrls[index];
  const failed =
    !uri || failedUri === uri || (!!beforeUri && failedUri === beforeUri);

  return (
    <Modal
      visible
      animationType="fade"
      onRequestClose={onClose}
      presentationStyle="fullScreen"
    >
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <View style={styles.heading}>
            <Text style={styles.title}>Your home, reimagined</Text>
            <Text style={styles.subtitle}>
              {beforeUri
                ? "Drag to compare before and after"
                : "Proposed design"}
            </Text>
          </View>
          <View style={styles.headerButtons}>
          {beforeUri ? (
            <Button
              label="Before"
              icon="zoom-in"
              onDark
              variant="secondary"
              onPress={() => setZoomUri(beforeUri)}
              accessibilityLabel="Zoom in on the before photo"
            />
          ) : null}
          {uri ? (
            <Button
              label={beforeUri ? "After" : "Zoom"}
              icon="zoom-in"
              onDark
              variant="secondary"
              onPress={() => setZoomUri(uri)}
              accessibilityLabel="Zoom in on the design"
            />
          ) : null}
          <Button
            label="Done"
            icon="x"
            onDark
            variant="secondary"
            onPress={onClose}
            accessibilityLabel="Close presentation and return to design"
          />
          </View>
        </View>

        <View
          style={styles.stage}
          onLayout={(e) => {
            widthRef.current = e.nativeEvent.layout.width;
            setWidth(widthRef.current);
          }}
        >
          {uri && !failed && (
            <View
              style={StyleSheet.absoluteFillObject}
              {...(beforeUri ? pan.panHandlers : {})}
            >
              {!!beforeUri && (
                <View
                  pointerEvents="none"
                  style={StyleSheet.absoluteFillObject}
                >
                  <Image
                    source={{ uri: beforeUri }}
                    style={StyleSheet.absoluteFillObject}
                    resizeMode="contain"
                    accessibilityLabel="Original house photo"
                    onError={() => setFailedUri(beforeUri)}
                  />
                </View>
              )}
              <View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFillObject,
                  {
                    width: beforeUri ? width * fraction : width,
                    overflow: "hidden",
                  },
                ]}
              >
                <Image
                  key={`${uri}:${retry}`}
                  source={{ uri }}
                  style={{ width, height: "100%" }}
                  resizeMode="contain"
                  accessibilityLabel={`Proposed design, image ${index + 1}`}
                  onLoad={() => setLoadedUri(uri)}
                  onError={() => setFailedUri(uri)}
                />
              </View>
              {!!beforeUri && (
                <>
                  <View
                    pointerEvents="none"
                    style={[styles.divider, { left: width * fraction - 1 }]}
                  >
                    <View style={styles.handle}>
                      <Text selectable={false} style={styles.arrows}>
                        ↔
                      </Text>
                    </View>
                  </View>
                </>
              )}
            </View>
          )}
          {failed ? (
            <View style={styles.message}>
              <Text style={styles.subtitle}>
                This image could not be loaded.
              </Text>
              {!!uri && (
                <Button
                  label="Retry image"
                  icon="refresh-cw"
                  onDark
                  variant="secondary"
                  onPress={() => {
                    setFailedUri(null);
                    setLoadedUri(null);
                    setRetry((value) => value + 1);
                  }}
                />
              )}
            </View>
          ) : loadedUri !== uri ? (
            <ActivityIndicator
              color="#FFFFFF"
              accessibilityLabel="Loading image"
            />
          ) : null}
        </View>

        <View style={styles.footer}>
          <View style={styles.controls}>
            {renderUrls.length > 1 && (
              <View style={styles.pager}>
                <Button
                  label="Previous"
                  onDark
                  variant="secondary"
                  disabled={index === 0}
                  onPress={() => setIndex((value) => value - 1)}
                />
                <Text accessibilityLiveRegion="polite" style={styles.subtitle}>
                  {index + 1} / {renderUrls.length}
                </Text>
                <Button
                  label="Next"
                  onDark
                  variant="secondary"
                  disabled={index === renderUrls.length - 1}
                  onPress={() => setIndex((value) => value + 1)}
                />
              </View>
            )}
          </View>
          <Text style={styles.note}>
            AI visualization · Final colors and materials may vary.
          </Text>
        </View>
        {zoomUri ? <PhotoViewer uri={zoomUri} onClose={() => setZoomUri(null)} /> : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0B1220" },
  header: {
    padding: Space.lg,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: Space.md,
  },
  // Wraps the zoom and Done buttons under the title on a phone.
  heading: { flexGrow: 1, flexShrink: 1, flexBasis: 220, gap: Space.xs },
  headerButtons: { flexDirection: "row", flexWrap: "wrap", gap: Space.sm },
  title: { color: "#FFFFFF", fontSize: FontSize.title, fontWeight: "700" },
  subtitle: { color: "#CBD5E1", fontSize: FontSize.callout },
  stage: { flex: 1, justifyContent: "center", alignItems: "center" },
  divider: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: "#FFFFFF",
  },
  handle: {
    position: "absolute",
    top: "50%",
    left: -21,
    marginTop: -22,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  arrows: { fontSize: 26, color: "#0B1220" },
  tag: {
    position: "absolute",
    top: Space.lg,
    backgroundColor: "#0B1220",
    color: "#FFFFFF",
    padding: Space.sm,
    borderRadius: 8,
  },
  message: { gap: Space.lg, alignItems: "center", padding: Space.lg },
  footer: { flexShrink: 0, padding: Space.lg, gap: Space.md },
  controls: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    gap: Space.lg,
  },
  pager: { flexDirection: "row", alignItems: "center", gap: Space.md },
  note: { color: "#CBD5E1", fontSize: FontSize.small, textAlign: "center" },
});
