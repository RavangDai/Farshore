import type { NextConfig } from "next";

// FARSHORE_DEPLOYMENT_MODE=online builds the online edition, and =arcade FARSHORE ARCADE (the trials alone;
// server/lib/deployment.ts). Neither has generative AI, so the voice and Oracle runtimes (Kokoro,
// transformers.js and the ONNX Runtime and sharp under it) are left out of every server function. That keeps
// each Vercel function far below its 250 MB limit, and the Docker image small; on Linux, ONNX Runtime alone
// installs hundreds of MB of CUDA libraries. The same code builds the full local game.
const hosted = /^(online|arcade)$/.test(process.env.FARSHORE_DEPLOYMENT_MODE?.trim().toLowerCase() ?? "");
// Only server/lib/kokoro.ts and server/oracle/retrieval.ts load them, lazily, and the online edition never
// calls either. Ignored, an import of one becomes a rejected promise, so nothing references the packages
// and no trace can include them (Next's own excludes, below, miss on Windows: it matches backslash paths).
const AI_MODULES = /^(@huggingface\/transformers|kokoro-js|phonemizer|onnxruntime-node)$/;
const AI_RUNTIME = ["node_modules/onnxruntime-node/**", "node_modules/@huggingface/transformers/**", "node_modules/kokoro-js/**", "node_modules/phonemizer/**"];
if (process.env.VERCEL && !hosted) console.warn("FARSHORE: building on Vercel without FARSHORE_DEPLOYMENT_MODE=online. The AI features need the game's own computer or model server; set FARSHORE_DEPLOYMENT_MODE=online in the Vercel project's environment variables for the online edition (docs/DEPLOY-VERCEL.md).");

const config: NextConfig = {
  // The self-contained server for `npm start` and the Dockerfile. Vercel packages the functions itself from the
  // traces (it sets VERCEL while building), so it builds Next's ordinary output.
  output: process.env.VERCEL ? undefined : "standalone",
  poweredByHeader: false,
  // No Next.js badge over the game in development; build and runtime errors
  // still open the overlay.
  devIndicators: false,
  // The voice engine loads its voices and native runtime from disk, so it must
  // stay a plain Node package rather than be bundled.
  serverExternalPackages: ["mongodb", "nodemailer", "kokoro-js", "phonemizer"],
  outputFileTracingIncludes: {
    // The trained Lotus rival's WebAssembly runtime, served by app/ort/[file].
    "/ort/[file]": ["./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm", "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs"],
    ...(hosted ? {} : {
      // The Oracle's embedding model runs on the same native runtime as the voice.
      "/api/oracle": [`./node_modules/onnxruntime-node/bin/napi-v3/${process.platform}/${process.arch}/**/*`],
      "/api/voice": [
        "./node_modules/kokoro-js/voices/**/*",
        `./node_modules/onnxruntime-node/bin/napi-v3/${process.platform}/${process.arch}/**/*`,
      ],
    }),
  },
  // The online edition never loads them (its AI routes answer before any model code runs).
  ...(hosted ? {
    outputFileTracingExcludes: { "/**": AI_RUNTIME, "/api/**": [...AI_RUNTIME, "node_modules/onnxruntime-web/**"] },
    webpack: (webpackConfig, { isServer, webpack }) => {
      if (isServer) webpackConfig.plugins.push(new webpack.IgnorePlugin({ resourceRegExp: AI_MODULES }));
      return webpackConfig;
    },
  } satisfies NextConfig : {}),
};
export default config;
