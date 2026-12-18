import type { NextConfig } from "next";

// FARSHORE_DEPLOYMENT_MODE=online builds the online edition, and =arcade FARSHORE ARCADE (the trials alone;
// server/lib/deployment.ts). No edition loads an AI model: the rivals play by the game's own rules and every
// voice is a recorded file, so the same build serves every mode.

const config: NextConfig = {
  // The self-contained server for `npm start` and the Dockerfile. Vercel packages the functions itself from the
  // traces (it sets VERCEL while building), so it builds Next's ordinary output.
  output: process.env.VERCEL ? undefined : "standalone",
  poweredByHeader: false,
  // No Next.js badge over the game in development; build and runtime errors
  // still open the overlay.
  devIndicators: false,
  serverExternalPackages: ["mongodb", "nodemailer"],
};
export default config;
