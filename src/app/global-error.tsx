"use client";

/**
 * The last boundary: the root layout itself failed, so there is no shell, no fonts and no
 * tokens to lean on. Plain, honest, and one way back.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ background: "#ffffff", color: "#2e0f33", fontFamily: "system-ui, sans-serif", margin: 0, padding: "48px 24px" }}>
        <main style={{ maxWidth: 560, margin: "0 auto" }}>
          <h1 style={{ fontSize: 28, letterSpacing: -0.6, margin: "0 0 12px" }}>Scrip could not render this page.</h1>
          <p style={{ color: "#6b5670", lineHeight: 1.6, margin: "0 0 24px" }}>
            Nothing was sent and nothing was charged. Your savings, your rule and every receipt are accounts on Solana; they are unaffected by whatever
            happened here.
          </p>
          <button type="button" onClick={reset} style={{ font: "inherit", padding: "10px 16px", borderRadius: 0, border: "none", background: "#2e0f33", color: "#fff", cursor: "pointer" }}>
            Try again
          </button>
          {error.digest ? <p style={{ marginTop: 24, color: "#8e7f91", fontFamily: "ui-monospace, monospace", fontSize: 13 }}>{error.digest}</p> : null}
        </main>
      </body>
    </html>
  );
}
