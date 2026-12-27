// Turns a program of this project into one file that node can run by itself.
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { build } from "esbuild";

const shim = "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);";
export const bundle = async (entry, outfile, options = {}) => {
  mkdirSync(dirname(outfile), { recursive: true });
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    logLevel: "error",
    legalComments: "none",
    banner: { js: `${options.first ?? ""}${shim}` },
    ...options.build,
  });
  return outfile;
};
