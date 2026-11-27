// Locates a full macOS SDK when `xcrun` fails or Nix clang's partial SDK lacks `libiconv.tbd`.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const MACOS_SDK_CANDIDATES = [
  "/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk",
  "/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk",
];

export class SdkLocator {
  static findMacosSdk(candidates: readonly string[] = MACOS_SDK_CANDIDATES): string | undefined {
    for (const sdk of candidates) {
      if (existsSync(`${sdk}/usr/lib/libiconv.tbd`)) {
        return sdk;
      }
    }
    return undefined;
  }

  static cargoEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
    if (process.platform !== "darwin") return { ...baseEnv };

    try {
      execFileSync("xcrun", ["--sdk", "macosx", "--show-sdk-path"], { stdio: "ignore" });
      return { ...baseEnv };
    } catch {
      const sdk = SdkLocator.findMacosSdk();
      if (!sdk) return { ...baseEnv };

      const existingFlags = baseEnv.RUSTFLAGS ? `${baseEnv.RUSTFLAGS} ` : "";
      return {
        ...baseEnv,
        SDKROOT: sdk,
        RUSTFLAGS: `${existingFlags}-C link-arg=-isysroot${sdk}`,
      };
    }
  }
}
