/**
 * tailwind.config.ts — Assurely Design Tokens (Reference Only)
 *
 * PROJECT_STRUCTURE.md specifies that "Ink/Sky/Paper/Harbor/Clay/Moss
 * tokens live here, nowhere else." However, this project uses
 * Tailwind CSS v4, which replaces JS/TS config files with CSS-first
 * configuration via @theme blocks.
 *
 * ALL TOKENS ARE DEFINED IN: app/globals.css
 *
 * Token mapping (Tailwind utility → CSS variable → design.md source):
 *
 *  bg-canvas        → --canvas         → #FAF6EC / #081528 (editorial cream / midnight navy)
 *  bg-surface       → --surface        → #FFFCF5 / #0E2039
 *  bg-surface-raised→ --surface-raised → #FFFFFF / #142B4A
 *  text-ink         → --ink            → #122E5A / #EDF3FB (celestial navy / moonlight)
 *  text-ink-muted   → --ink-muted      → #4E617D / #A9BBD4
 *  bg-harbor        → --harbor         → #173E74 / #7AB8E8 (primary navy / sky dark)
 *  bg-harbor-strong → --harbor-strong  → #0E2A54 / #A6D1F2
 *  bg-sky / text-sky→ --sky            → #4A94CC / #7AC0F0 (luminous sky blue)
 *  bg-sky-strong    → --sky-strong     → #1B6CA8 / #A5D6F7
 *  bg-gold          → --gold           → #B98A3A / #DFB86C (warm brand gold)
 *  bg-gold-strong   → --gold-strong    → #875F1D / #F0D399
 *  bg-gold-bright   → --gold-bright    → #DFB86C / #F0D399
 *  bg-teal          → --teal           → #1D6E7A / #6CC8D1
 *  bg-moss          → --moss           → #356847 / #6FBC86
 *  bg-sand          → --sand           → #EFE0BF / #3A3224
 *  bg-amber         → --amber          → #A86416 / #F4C46B (Tier 1 attention)
 *  bg-clay          → --clay           → #A34430 / #E3846C (Tier 2 critical risk)
 *  border-line      → --line           → #D4DCE8 / #243D60
 *  bg-register-sky  → --register-sky   → #EAF1FA / #071426
 *  bg-register-paper→ --register-paper → #FBF7EE / #0B1B33
 *
 *  font-display     → DM Serif Display → display / hero headings
 *  font-body        → IBM Plex Sans    → UI / body copy
 *  font-mono        → IBM Plex Mono    → evidence / UIN / hashes / dates
 *
 *  rounded-input    → 14px             → §4
 *  rounded-card     → 20px             → §4
 *  rounded-hero     → 28px             → §4
 *
 * Do NOT add functional configuration here. If you need to change a
 * token, edit the @theme inline block in app/globals.css.
 */

import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
};

export default config;
