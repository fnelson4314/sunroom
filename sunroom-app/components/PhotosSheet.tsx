import { useFlowBar } from "@/hooks/useIsPhone";
import { pingLive } from "@/services/livePing";
import Button from "@/components/ui/Button";
import FloatPanel from "@/components/ui/FloatPanel";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { useDesignSession } from "@/contexts/DesignSession";
import {
  type ExtraPhoto,
  getSession,
  photoUploadName,
  updateSession,
  uploadHousePhoto,
} from "@/services/api";
import { notice } from "@/utils/confirm";
import { watchReadOnly } from "@/services/watchMode";
import { photosToFiles, pickPhotoWeb, saveFilesToDevice } from "@/utils/savePhotos";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

/**
 * THE APPOINTMENT'S PHOTOS (user, 2026-10-15). The main photo is still the one
 * the design is built on and still comes first; after the points are placed
 * the rep may take more (the side of the house, the existing deck, a problem
 * spot). They live on the row as `extra_photos` so the watching manager and
 * whoever picks the job up afterwards see them, and here so the rep can look
 * back at them mid-design without them ever being on screen uninvited.
 *
 * `readOnly` is the manager's view (the watch screen, session detail for
 * someone else's job): no Add, and the list comes from the caller.
 */
export default function PhotosSheet({
  visible,
  onClose,
  sessionId,
  mainPhoto,
  readOnly = false,
  photos: given,
}: {
  visible: boolean;
  onClose: () => void;
  sessionId: string | null;
  mainPhoto?: string | null;
  readOnly?: boolean;
  photos?: ExtraPhoto[] | null;
}) {
  const [photos, setPhotos] = useState<ExtraPhoto[]>(given ?? []);
  const [loaded, setLoaded] = useState(!!given);
  const [pending, setPending] = useState<string[]>([]);
  const [viewer, setViewer] = useState<number | null>(null);
  const [files, setFiles] = useState<File[] | null>(null);
  const listRef = useRef<ExtraPhoto[]>(given ?? []);

  useEffect(() => {
    if (given) {
      setPhotos(given);
      listRef.current = given;
    }
  }, [given]);

  // Load the row's list each time the sheet opens (the rep may have added a
  // photo on another screen; the manager reads it off the poll instead).
  useEffect(() => {
    if (!visible || given || !sessionId) return;
    let alive = true;
    getSession(sessionId)
      .then((s) => {
        if (!alive) return;
        const list = (s?.extra_photos ?? []) as ExtraPhoto[];
        listRef.current = list;
        setPhotos(list);
      })
      .catch(() => {})
      .finally(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, [visible, sessionId]);

  const all = [mainPhoto, ...photos.map((p) => p.url)].filter(Boolean) as string[];

  // Fetched into memory as the sheet opens, so "Save" can call the share
  // sheet inside the tap (see utils/savePhotos).
  useEffect(() => {
    if (!visible || Platform.OS !== "web") return;
    setFiles(null);
    let alive = true;
    photosToFiles(all).then((f) => alive && setFiles(f));
    return () => {
      alive = false;
    };
  }, [visible, all.join("|")]);

  const add = async () => {
    if (!sessionId) return;
    // This sheet opens from the HEADER, outside the watch guard, so a manager
    // watching read-only could add to the rep's photos (QA 2026-10-29,
    // finding 6). Override is how a manager changes the design.
    if (watchReadOnly(sessionId)) {
      notice("You're watching. Press Override to add photos to this design.", "Read-only");
      return;
    }
    let uri: string | null = null;
    if (Platform.OS === "web") uri = await pickPhotoWeb();
    else {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return;
      const r = await ImagePicker.launchCameraAsync({ quality: 0.85 });
      uri = r.canceled ? null : r.assets[0]?.uri ?? null;
    }
    if (!uri) return;
    setPending((p) => [...p, uri!]);
    try {
      const url = await uploadHousePhoto(uri, photoUploadName(`extra-${sessionId}`));
      // Appended to the row's list AS IT IS NOW, not the copy loaded when the
      // sheet opened: someone else's photo added since would be dropped.
      const current = await getSession(sessionId)
        .then((s) => (s?.extra_photos ?? listRef.current) as ExtraPhoto[])
        .catch(() => listRef.current);
      const next = [...current, { url, at: new Date().toISOString() }];
      await updateSession(sessionId, { extra_photos: next });
      pingLive(sessionId, "photos");
      listRef.current = next;
      setPhotos(next);
    } catch (e: any) {
      notice(
        e?.message ?? "The photo could not be saved. Check your connection and try again.",
        "Photo not saved",
      );
    } finally {
      setPending((p) => p.filter((x) => x !== uri));
    }
  };

  const save = async () => {
    if (Platform.OS !== "web") {
      notice("Saving to the device is available in the web app.", "Not available");
      return;
    }
    const r = await saveFilesToDevice(files ?? []);
    if (r === "downloaded") notice(`${files!.length} photo(s) saved to your Downloads.`, "Photos saved");
  };

  return (
    <>
      <FloatPanel visible={visible} onClose={onClose} anchor="center" width={620}>
        <View style={styles.head}>
          <Text style={styles.title}>Photos</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close photos">
            <Icon name="x" size="md" color={Colors.text.secondary} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          {!sessionId && !readOnly ? (
            <Text style={styles.hint}>
              Extra photos can be added once this design is saved online. Check your
              connection.
            </Text>
          ) : null}
          {!loaded && !given ? <ActivityIndicator color={Colors.primary} /> : null}
          <View style={styles.grid}>
            {all.map((u, i) => (
              <Pressable
                key={u}
                onPress={() => setViewer(i)}
                style={styles.thumb}
                accessibilityLabel={i === 0 && mainPhoto ? "Main photo" : `Photo ${i + 1}`}
              >
                <Image source={{ uri: u }} style={styles.thumbImg} resizeMode="cover" />
                {i === 0 && mainPhoto ? <Text style={styles.tag}>Main</Text> : null}
              </Pressable>
            ))}
            {pending.map((u) => (
              <View key={u} style={styles.thumb}>
                <Image source={{ uri: u }} style={[styles.thumbImg, { opacity: 0.45 }]} />
                <ActivityIndicator style={StyleSheet.absoluteFill} color={Colors.white} />
              </View>
            ))}
          </View>
          {all.length === 0 && loaded ? <Text style={styles.hint}>No photos yet.</Text> : null}
        </ScrollView>
        <View style={styles.foot}>
          <Button
            label="Save to device"
            icon="download"
            variant="secondary"
            onPress={save}
            disabled={Platform.OS === "web" && !files?.length}
            loading={Platform.OS === "web" && visible && files === null && all.length > 0}
          />
          {!readOnly ? (
            <Button label="Take photo" icon="camera" onPress={add} disabled={!sessionId} />
          ) : null}
        </View>
      </FloatPanel>

      <Modal visible={viewer !== null} transparent animationType="fade" onRequestClose={() => setViewer(null)}>
        <View style={styles.viewer}>
          {viewer !== null && all[viewer] ? (
            <Image source={{ uri: all[viewer] }} style={styles.full} resizeMode="contain" />
          ) : null}
          <Pressable style={styles.close} onPress={() => setViewer(null)} accessibilityLabel="Close photo">
            <Icon name="x" size="lg" color={Colors.white} />
          </Pressable>
          {viewer !== null && viewer > 0 ? (
            <Pressable style={[styles.nav, { left: 12 }]} onPress={() => setViewer(viewer - 1)} accessibilityLabel="Previous photo">
              <Icon name="chevron-left" size="lg" color={Colors.white} />
            </Pressable>
          ) : null}
          {viewer !== null && viewer < all.length - 1 ? (
            <Pressable style={[styles.nav, { right: 12 }]} onPress={() => setViewer(viewer + 1)} accessibilityLabel="Next photo">
              <Icon name="chevron-right" size="lg" color={Colors.white} />
            </Pressable>
          ) : null}
          {viewer !== null ? (
            <Text style={styles.counter}>{`${viewer + 1} of ${all.length}`}</Text>
          ) : null}
        </View>
      </Modal>
    </>
  );
}

/** The header button on every flow screen: this design's photos. */
export function PhotosButton() {
  const { draftId, photoUri } = useDesignSession();
  const [open, setOpen] = useState(false);
  const { photosWord } = useFlowBar();
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Photos for this design"
        // An OUTLINED pill with a camera and a word: the Examples button beside
        // it is a SOLID pill with a picture icon, and the two read as one
        // control when this was a bare picture icon (user, 2026-10-15).
        style={({ pressed }) => [headerBtn.pill, pressed && headerBtn.pressed]}
      >
        <Icon name="camera" size="sm" color={Colors.white} />
        {photosWord && <Text style={headerBtn.pillText}>Photos</Text>}
      </Pressable>
      <PhotosSheet
        visible={open}
        onClose={() => setOpen(false)}
        sessionId={draftId}
        mainPhoto={photoUri || null}
      />
    </>
  );
}

/** Shared with the bell: a quiet icon button on the app bar. */
export const headerBtn = StyleSheet.create({
  button: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.md,
    borderWidth: Hairline.base,
    borderColor: "rgba(255,255,255,0.22)",
  },
  pressed: { backgroundColor: "rgba(255,255,255,0.14)" },
  pill: {
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.7)",
  },
  pillText: { color: Colors.white, fontSize: FontSize.small, fontWeight: "700" },
});

const styles = StyleSheet.create({
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md,
    borderBottomWidth: Hairline.base,
    borderBottomColor: Colors.border,
  },
  title: { fontSize: FontSize.subhead, fontWeight: "700", color: Colors.text.primary },
  body: { padding: Space.lg, gap: Space.md },
  hint: { fontSize: FontSize.small, color: Colors.text.secondary },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: Space.sm },
  thumb: {
    width: 132,
    height: 100,
    borderRadius: Radius.md,
    overflow: "hidden",
    backgroundColor: Colors.surfaceAlt,
  },
  thumbImg: { width: "100%", height: "100%" },
  tag: {
    position: "absolute",
    left: 6,
    top: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.sm,
    backgroundColor: "rgba(10,18,30,0.72)",
    color: Colors.white,
    fontSize: FontSize.tiny,
    fontWeight: "700",
  },
  foot: {
    flexShrink: 0,
    flexDirection: "row",
    // Two lines on a 320 wide phone rather than "Save to device" off the edge.
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: Space.sm,
    padding: Space.md,
    borderTopWidth: Hairline.base,
    borderTopColor: Colors.border,
  },
  viewer: { flex: 1, backgroundColor: "rgba(5,8,12,0.94)", alignItems: "center", justifyContent: "center" },
  full: { width: "100%", height: "100%" },
  close: { position: "absolute", top: 20, right: 20, padding: 8 },
  nav: {
    position: "absolute",
    top: "50%",
    padding: 12,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  counter: {
    position: "absolute",
    bottom: 24,
    color: Colors.white,
    fontSize: FontSize.small,
    backgroundColor: "rgba(0,0,0,0.5)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
});
