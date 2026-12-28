import styles from "./VoiceOrbGlobe.module.css";

export type VoiceOrbState =
  | "idle"
  | "preparing"
  | "connecting"
  | "listening"
  | "micActive"
  | "speaking"
  | "muted"
  | "error"
  | "ended";

const DOT_RINGS = [
  { count: 1, radius: 0 },
  { count: 6, radius: 14 },
  { count: 12, radius: 28 },
  { count: 18, radius: 42 },
  { count: 22, radius: 56 },
] as const;

/** Affect-UI-inspired dot-sphere voice orb. Purely decorative companion to text status — never opens an audio device. */
export default function VoiceOrbGlobe({ state, size = 148 }: { state: VoiceOrbState; size?: number }) {
  return (
    <div
      className={styles.orb}
      data-state={state}
      aria-hidden="true"
      style={{ width: size, height: size }}
    >
      <span className={styles.aura} />
      <span className={styles.ring} />
      <span className={styles.ringInner} />
      <div className={styles.sphere}>
        {DOT_RINGS.map((ring, ringIndex) =>
          Array.from({ length: ring.count }, (_, idx) => {
            const angle = (idx / ring.count) * Math.PI * 2;
            const x = 50 + Math.cos(angle) * (ring.radius * 0.72);
            const y = 50 + Math.sin(angle) * (ring.radius * 0.72);
            const delay = `${((ringIndex * 90 + idx * 35) % 900) * -1}ms`;
            return (
              <span
                key={`${ringIndex}-${idx}`}
                className={styles.dot}
                style={{
                  insetInlineStart: `${x}%`,
                  insetBlockStart: `${y}%`,
                  animationDelay: delay,
                }}
              />
            );
          })
        )}
      </div>
      <div className={styles.bars}>
        {[0, 1, 2, 3, 4].map((index) => (
          <i key={index} />
        ))}
      </div>
    </div>
  );
}
