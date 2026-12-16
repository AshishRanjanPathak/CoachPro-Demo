import { ImageResponse } from "next/og";

export const alt = "BONOBO — Athletic Coaching & Training Path Portal";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px",
          background: "linear-gradient(135deg, #0b0b0d 0%, #15171b 55%, #072614 100%)",
          color: "#f5f5f7",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
          <div
            style={{
              width: "64px",
              height: "64px",
              borderRadius: "18px",
              background: "#00b954",
              color: "#002109",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "34px",
              fontWeight: 900,
            }}
          >
            B
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: "28px", fontWeight: 900, letterSpacing: "0.08em" }}>
              BONOBO
            </span>
            <span style={{ fontSize: "16px", color: "#4ae176", fontWeight: 700 }}>
              COACHPRO PERFORMANCE PORTAL
            </span>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px", maxWidth: "920px" }}>
          <div style={{ fontSize: "62px", fontWeight: 900, lineHeight: 1.08, letterSpacing: "-0.02em" }}>
            Train Smarter. Track Every Set. Sync With Your Coach.
          </div>
          <div style={{ fontSize: "26px", color: "#c4c7c8", lineHeight: 1.4 }}>
            Private athlete training paths, recovery check-ins, PR progression, and coach messaging — bilingual EN/ES.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", gap: "14px", fontSize: "20px", fontWeight: 700, color: "#4ae176" }}>
            <span>VERIN FC</span>
            <span style={{ color: "#6e6e73" }}>•</span>
            <span>RCRTRAINING</span>
            <span style={{ color: "#6e6e73" }}>•</span>
            <span>INVITATION-ONLY</span>
          </div>
          <span style={{ fontSize: "20px", color: "#a1a1a6" }}>coachpro-demo.vercel.app</span>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
