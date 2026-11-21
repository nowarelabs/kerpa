// Minimal build for the vendored Kerpa fork of TypeDoc.
//
// The upstream `hereby build` also emits declarations, the options schema and
// browser translations, none of which the desktop docs page needs. This script
// only produces the two runtime artefacts:
//
//  - `dist/`     the Node entry points used by `bin/typedoc`
//  - `static/main.js` the search/theme bundle copied into the docs output
//
// @ts-check

import esbuild from "esbuild";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const external = [
    "@kerpa/typedoc",

    // These imports each have their own bundle, which they resolve to.
    "#utils",
    "#models",
    "#serialization",
    "#node-utils",

    // Third parties are resolved from node_modules at runtime.
    "@gerrit0/mini-shiki",
    "lunr",
    "markdown-it",
    "minimatch",
    "yaml",
    "typescript",
];

await esbuild.build({
    absWorkingDir: root,
    entryPoints: [
        // library split
        "src/lib/utils-common.ts",
        "src/lib/models.ts",
        "src/lib/node-utils.ts",
        "src/lib/serialization.ts",

        // entry points
        "src/lib/browser-utils.ts",
        "src/lib/index.ts",
        "src/lib/cli.ts",
    ],
    platform: "node",
    bundle: true,
    outdir: "dist",
    logLevel: "info",
    format: "esm",
    target: "node18",
    external,
});

await esbuild.build({
    absWorkingDir: root,
    entryPoints: ["src/frontend/bootstrap.ts"],
    bundle: true,
    minify: true,
    outfile: "static/main.js",
    logLevel: "info",
});
