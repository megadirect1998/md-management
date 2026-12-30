const CLOUD = 'M13 37a9 9 0 0 1-1-18 12 12 0 0 1 23-2 10 10 0 0 1 1 20Z'
const SHADE = 'M13 37a9 9 0 0 1-7-6c6 3 26 3 39-4a10 10 0 0 1-9 10Z'

/** 하루치 구름. 쓴 만큼(0~1) 왼쪽부터 검은 구름이 된다. */
export const Cloud = ({ used }: { used: number }) => (
  <svg viewBox="0 0 48 48">
    <path d={CLOUD} fill="#fffdf6" /><path d={SHADE} fill="#bcd7e6" /><path d={CLOUD} fill="none" stroke="#8fb9cf" strokeWidth="1.5" />
    {used > 0 && (
      <g style={{ clipPath: `inset(-2px ${(1 - used) * 100}% -2px -2px)` }}>
        <path d={CLOUD} fill="#4b5262" /><path d={SHADE} fill="#2f3441" /><path d={CLOUD} fill="none" stroke="#262a35" strokeWidth="1.5" />
        <path d="M14 23q2-3 6-3M24 14q4-3 7 1" fill="none" stroke="#7d8597" strokeWidth="2" strokeLinecap="round" />
      </g>
    )}
  </svg>
)

export const Camera = () => (
  <svg className="corner" viewBox="0 0 48 48" aria-hidden="true"><rect x="6" y="14" width="36" height="24" rx="5" fill="#5f8fa3"/><path d="M16 14l3-5h10l3 5Z" fill="#4a7487"/><circle cx="24" cy="26" r="8.500" fill="#f8f1de"/><circle cx="24" cy="26" r="5.500" fill="#33566a"/><circle cx="22.500" cy="24.500" r="1.700" fill="#fff"/><rect x="34" y="17.500" width="4.500" height="3.500" rx="1" fill="#f9c846"/></svg>
)
