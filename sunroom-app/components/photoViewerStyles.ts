import { StyleSheet } from "react-native";

// Shared by PhotoViewer and its web twin.
export const styles = StyleSheet.create({
  stage: { flex: 1, backgroundColor: "#000" },
  close: {
    position: "absolute",
    top: 52,
    right: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(17,22,28,0.7)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.5)",
  },
});
