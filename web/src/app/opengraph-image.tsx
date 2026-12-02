import { ImageResponse } from "next/og";

export const alt = "Find your Wrapped 2026 Audio Twin";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          color: "white",
          background: "linear-gradient(135deg, #7b2ff7 0%, #c23cc9 50%, #ff6a3d 100%)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 36, fontWeight: 800 }}>
          <div style={{ display: "flex", position: "relative", width: 56, height: 40 }}>
            <div style={{ position: "absolute", left: 0, width: 40, height: 40, borderRadius: 40, background: "#1ed760" }} />
            <div style={{ position: "absolute", left: 18, width: 40, height: 40, borderRadius: 40, background: "#ff6ad5", opacity: 0.85 }} />
          </div>
          audio twin
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 112, fontWeight: 900, lineHeight: 0.95, letterSpacing: -4 }}>Your Audio Twin</div>
          <div style={{ fontSize: 112, fontWeight: 900, lineHeight: 0.95, letterSpacing: -4 }}>is out there.</div>
          <div style={{ marginTop: 28, fontSize: 36, opacity: 0.9 }}>Enter your Wrapped card. Find each other.</div>
        </div>
      </div>
    ),
    size,
  );
}
