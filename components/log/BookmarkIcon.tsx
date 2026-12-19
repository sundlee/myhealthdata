/** 책갈피 리본 모양. 켜지면 속을 채우고, 꺼지면 테두리만 그린다. */
export default function BookmarkIcon({ filled, size }: { filled: boolean; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={filled ? "currentColor" : "none"}
      stroke="currentColor" strokeWidth={2} strokeLinejoin="round">
      <path d="M6 3h12v18l-6-5-6 5z" />
    </svg>
  );
}
