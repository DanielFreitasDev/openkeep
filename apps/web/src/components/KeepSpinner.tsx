/**
 * Keep's progress spinner: the Material "paper spinner" Keep draws in its
 * header while it syncs — an 18px ring, 2px wide, that grows and shrinks as it
 * turns (a 1568ms rotation, 1333ms arcs, a 5332ms fill cycle). Pure CSS, in
 * the current colour; the keyframes live in styles/app.css.
 */
export function KeepSpinner({ className = '', size = 18 }: { className?: string; size?: number }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={`keep-spinner ${className}`}
    >
      <span className="keep-spinner-layer">
        <span className="keep-spinner-clipper keep-spinner-left">
          <span className="keep-spinner-circle" />
        </span>
        <span className="keep-spinner-gap">
          <span className="keep-spinner-circle" />
        </span>
        <span className="keep-spinner-clipper keep-spinner-right">
          <span className="keep-spinner-circle" />
        </span>
      </span>
    </span>
  );
}
