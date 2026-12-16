export function Mark() {
  return (
    <svg aria-hidden="true" width="38" height="38" viewBox="0 0 64 64" fill="currentColor">
      <path d="M20 3H42L58 19V41L52 47L45 40L48 37V23L38 13H24L13 24V38L24 49H34L44 59H20L3 42V20Z M25 29H38L63 54H50Z"/>
    </svg>
  );
}

export default function Seal() {
  return (
    <div className="seal" aria-hidden="true">
      <img
        src="/qbx-medallion.webp"
        width="1536"
        height="1024"
        className="medallion"
        alt=""
        fetchPriority="high"
        decoding="async"
        draggable="false"
      />
    </div>
  );
}
