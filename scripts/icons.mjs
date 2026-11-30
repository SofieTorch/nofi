// Makes the app's icons (src-tauri/icons/) from their two sources: `npm run icons`.
//
// - app-icon.svg, square, for Windows, Linux, iOS and Android (which round it themselves).
// - src-tauri/icons/Typei.icon, made in Icon Composer, for macOS 26 and later: compiled here into
//   src-tauri/icons/Assets.car, with its Liquid Glass (light, dark and tinted), which the built app
//   carries (see tauri.conf.json, Info.plist). It's compiled here rather than while building the
//   app, since Xcode's compiler for it fails on GitHub's machines. For the Dock while developing,
//   and for older macOS, icon.icns is a picture of it (light), drawn by Icon Composer's own tool,
//   with the margin and shadow a Mac icon has around it.
//
// Needs Xcode 26 (26.3 is known to work; 26.6's compiler crashes on this icon). Afterwards,
// `npm run tauri dev` shows the new icon: the app's code is marked as changed, since that's where
// the Dock icon is built in.
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ICTOOL = "/Applications/Xcode.app/Contents/Applications/Icon Composer.app/Contents/Executables/ictool";
const run = (command, args) => execFileSync(command, args, { stdio: ["ignore", "ignore", "inherit"] });
const work = mkdtempSync(join(tmpdir(), "typei-icons-"));

try {
  // Every platform's icons, from the square design.
  run("npx", ["tauri", "icon", "app-icon.svg"]);

  // The Mac icon: Typei.icon drawn at 1024 px, on 824 of a 1024 canvas (centred), with a soft shadow.
  const drawn = join(work, "drawn.png");
  try {
    run(ICTOOL, ["src-tauri/icons/Typei.icon", "--export-image", "--output-file", drawn, "--platform", "macOS", "--rendition", "Default", "--width", "512", "--height", "512", "--scale", "2"]);
  } catch {
    console.error("\nCouldn't draw Typei.icon: this needs Xcode 26 (Icon Composer comes with it).\n");
    process.exit(1);
  }
  const picture = `data:image/png;base64,${readFileSync(drawn).toString("base64")}`;
  const svg = join(work, "mac.svg");
  writeFileSync(
    svg,
    `<svg width="1024" height="1024" viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
<defs><filter id="shadow" x="-10%" y="-10%" width="120%" height="125%"><feGaussianBlur in="SourceAlpha" stdDeviation="10"/><feComponentTransfer><feFuncA type="linear" slope="0.28"/></feComponentTransfer></filter></defs>
<image xlink:href="${picture}" x="100" y="112" width="824" height="824" filter="url(#shadow)"/>
<image xlink:href="${picture}" x="100" y="100" width="824" height="824"/>
</svg>`,
  );
  const mac = join(work, "mac");
  run("npx", ["tauri", "icon", svg, "--output", mac]);
  copyFileSync(join(mac, "icon.icns"), "src-tauri/icons/icon.icns");

  // The Liquid Glass icon, compiled as Tauri's bundler would: named Icon (Info.plist's CFBundleIconName).
  const glass = join(work, "glass");
  cpSync("src-tauri/icons/Typei.icon", join(work, "Icon.icon"), { recursive: true });
  mkdirSync(glass);
  const said = spawnSync(
    "xcrun",
    ["actool", join(work, "Icon.icon"), "--compile", glass, "--output-format", "human-readable-text", "--notices", "--warnings",
      "--output-partial-info-plist", join(work, "partial.plist"), "--app-icon", "Icon", "--include-all-app-icons",
      "--enable-on-demand-resources", "NO", "--development-region", "en", "--target-device", "mac",
      "--minimum-deployment-target", "10.13", "--platform", "macosx"],
    { encoding: "utf8" },
  );
  if (!existsSync(join(glass, "Assets.car"))) {
    console.error(`\nCouldn't compile Typei.icon into Assets.car. Xcode's compiler said:\n${said.stdout}${said.stderr}`);
    console.error("(If it says nothing useful, its helper may be stuck: `pkill -x ibtoold`, then try again.)\n");
    process.exit(1);
  }
  copyFileSync(join(glass, "Assets.car"), "src-tauri/icons/Assets.car");

  // (The Dock icon is built into the app's code: marked as changed, so it's built again.)
  const now = new Date();
  utimesSync("src-tauri/src/lib.rs", now, now);
  console.log("Icons made in src-tauri/icons/.");
} finally {
  rmSync(work, { recursive: true, force: true });
}
