// The shared WaspLine core: the exact same file the Chrome extension ships.
//
// In this monorepo it is resolved straight out of extension/js, so a fix to the
// core reaches the plugin on the next build with no copy step. The generated
// release repository (itsplawan/waspline-obsidian) contains only the plugin, so
// its copy of this one file imports the vendored core instead.
import "../../extension/js/waspline.js";
