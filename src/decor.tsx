const ICONS = {
  dashboard: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',
  status: 'M4 5h16v15H4zM4 10h16M4 15h16M10 10v10',
  my: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4',
  inbox: 'M9 11l3 3 9-10M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  employees: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  calendar: 'M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M16 2v4M8 2v4M3 10h18',
  notices: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5',
  payouts: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M7 9l2.5 6L12 9l2.5 6L17 9',
  settings: 'M4 6h10M18 6h2M4 12h2M10 12h10M4 18h8M16 18h4M16 4v4M8 10v4M14 16v4',
  password: 'M8 11a5 5 0 1 0 0 10 5 5 0 0 0 0-10M11.5 12.5L21 3M16 8l3 3',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
}

export const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>
)

const TREES = [[250, 88, 1], [290, 92, 1.4], [330, 92, 0.9], [640, 84, 0.8], [668, 86, 1.1], [930, 90, 1], [972, 94, 1.5], [1018, 94, 1], [1225, 92, 0.9], [1262, 96, 1.2], [1310, 96, 0.8]]
const SNOW = [[40, 20], [105, 62], [170, 30], [215, 74], [300, 14], [385, 40], [450, 66], [505, 22], [570, 48], [610, 12], [735, 34], [790, 60], [850, 18], [905, 46], [1070, 26], [1120, 58], [1165, 12], [1215, 44], [1290, 24], [1345, 60], [1385, 32]]

/** 화면 위쪽 겨울 풍경. 장식이라 화면 낭독기에는 읽히지 않는다. */
export const Scene = () => (
  <svg className="scene" viewBox="0 0 1400 120" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <path fill="#5f76a8" d="M0 80Q180 20 380 62T760 60T1080 38T1400 66V120H0z" />
    <path fill="#9db1d6" d="M0 96Q220 60 470 84T900 78T1400 88V120H0z" />
    {TREES.map(([x, y, k]) => (
      <g key={x} transform={`translate(${x} ${y}) scale(${k})`}>
        <path fill="#5b4532" d="M-2 0h4v5h-4z" />
        <path fill="#1f4f49" d="M0-40L10-24H-10zM0-30L13-11H-13zM0-19L16 1H-16z" />
        <path fill="#fff" d="M0-40L5-32L1-34L-4-31zM0-28L7-20L1-23L-6-19zM0-16L8-8L1-11L-8-7z" />
      </g>
    ))}
    <path fill="#f7f5ef" d="M0 104Q260 86 620 102T1400 100V121H0z" />
    {SNOW.map(([x, y]) => <circle key={x} cx={x} cy={y} r={x % 3 ? 1.6 : 2.4} fill="#fff" />)}
  </svg>
)
