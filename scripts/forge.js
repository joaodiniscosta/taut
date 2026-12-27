// The npm wrapper of forge ends with 0 even when a test fails, so everything
// here calls the program itself.
import { createRequire } from "node:module";

const { platform, arch } = process;
const os = { linux: "linux", darwin: "darwin", win32: "win32" }[platform];
const near = createRequire(createRequire(import.meta.url).resolve("@foundry-rs/forge/package.json"));
export const forge = near.resolve(
  `@foundry-rs/forge-${os}-${arch === "x64" ? "amd64" : arch}/bin/forge${platform === "win32" ? ".exe" : ""}`,
);
