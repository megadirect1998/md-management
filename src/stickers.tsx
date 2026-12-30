/** 내 연차 화면의 다이어리 스티커. 하루에 한 장씩 차례로 쓴다. */
const STICKERS = [
  <><circle cx="24" cy="24" r="9.5" fill="#f9c846"/><path d="M24 6v5M24 37v5M6 24h5M37 24h5M11 11l4 4M33 33l4 4M37 11l-4 4M15 33l-4 4" stroke="#f3a52e" strokeWidth="3.4" strokeLinecap="round"/><path d="M20.500 23v1M27.500 23v1M21 27.500q3 2.500 6 0" stroke="#8a5a1c" strokeWidth="1.600" fill="none" strokeLinecap="round"/></>, // sun
  <><rect x="6" y="14" width="36" height="24" rx="5" fill="#5f8fa3"/><path d="M16 14l3-5h10l3 5Z" fill="#4a7487"/><circle cx="24" cy="26" r="8.500" fill="#f8f1de"/><circle cx="24" cy="26" r="5.500" fill="#33566a"/><circle cx="22.500" cy="24.500" r="1.700" fill="#fff"/><rect x="34" y="17.500" width="4.500" height="3.500" rx="1" fill="#f9c846"/></>, // cam
  <><path d="M9 39C6 18 20 7 41 8c1 21-10 34-29 28Z" fill="#74b05a"/><path d="M8 42C14 30 22 21 34 15M20 27v-9M26 21.500h9M16 32h9" stroke="#437a3a" strokeWidth="2" fill="none" strokeLinecap="round"/></>, // leaf
  <><path d="M6 17a18 18 0 0 0 36 0Z" fill="#4f9a4a"/><path d="M9 17a15 15 0 0 0 30 0Z" fill="#f3efcf"/><path d="M11 17a13 13 0 0 0 26 0Z" fill="#ec6a5c"/><path d="M18 20v2.500M24 21v2.500M30 20v2.500M21 26v2M27 26v2" stroke="#4a2a22" strokeWidth="2" strokeLinecap="round"/></>, // melon
  <><path d="M15 24h18l-9 19Z" fill="#dba35c"/><path d="M18 30l9 6M30 30l-9 6" stroke="#b97f3e" strokeWidth="1.500"/><circle cx="24" cy="16" r="10.500" fill="#f5b7bd"/><path d="M13 21c3 5 5 0 8 3s5 0 7-1 5 1 7-3" fill="#f5b7bd"/><circle cx="24" cy="5.500" r="3" fill="#d9463e"/></>, // ice
  <><path d="M13 37a9 9 0 0 1-1-18 12 12 0 0 1 23-2 10 10 0 0 1 1 20Z" fill="#fffdf6"/><path d="M13 37a9 9 0 0 1-7-6c6 3 26 3 39-4a10 10 0 0 1-9 10Z" fill="#bcd7e6"/><path d="M13 37a9 9 0 0 1-1-18 12 12 0 0 1 23-2 10 10 0 0 1 1 20Z" fill="none" stroke="#8fb9cf" strokeWidth="1.500"/></>, // cloud
  <><ellipse cx="24" cy="31" rx="19" ry="6" fill="#e8bd5f"/><path d="M13 30C13 11 35 11 35 30Z" fill="#f4d98a"/><path d="M13 25c6 4 16 4 22 0v5c-6 4-16 4-22 0Z" fill="#cf5a48"/></>, // hat
  <><path d="M5 24 43 8 32 40 22 29Z" fill="#fffdf4"/><path d="M43 8 22 29l-1 11 6-7Z" fill="#a9c9d8"/><path d="M5 24 43 8 22 29Z" fill="#dcebf0"/><path d="M5 24 43 8 32 40 22 29Z" fill="none" stroke="#7ba5b8" strokeWidth="1.400" strokeLinejoin="round"/></>, // plane
]
export const CAMERA = 1

export const Sticker = ({ n, className }: { n: number; className?: string }) => (
  <svg className={className} viewBox="0 0 48 48" aria-hidden="true">{STICKERS[n % STICKERS.length]}</svg>
)
