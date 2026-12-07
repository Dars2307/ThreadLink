import { useId } from "react";

/**
 * Monochrome moving dot field, adapted to ThreadLink from Magic UI's
 * Animated Grid Pattern approach. It deliberately uses SVG patterns rather
 * than a colour gradient so it obeys the dashboard design contract.
 */
export function AnimatedDotField() {
  const patternId = useId();
  return (
    <svg
      aria-hidden="true"
      className="tl-dot-field"
      focusable="false"
      preserveAspectRatio="none"
      viewBox="0 0 100 100"
    >
      <defs>
        <pattern id={patternId} width="4" height="4" patternUnits="userSpaceOnUse">
          <circle cx="0.7" cy="0.7" r="0.38" fill="currentColor" />
        </pattern>
      </defs>
      <rect width="100" height="100" fill={`url(#${patternId})`} />
    </svg>
  );
}
