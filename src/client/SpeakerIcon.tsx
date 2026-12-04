/** Small speaker glyph drawn locally so the browser half stays dependency-free. */
export function SpeakerIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 9v6h4l5 4V5L8 9H4Z" fill="currentColor" />
      <path d="M16 9c1.6 1.5 1.6 4.5 0 6M18.5 6.5c3 3 3 8 0 11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}
