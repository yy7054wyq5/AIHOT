// 侧栏用的图标：两根 K 线。写在自己这里，不借引擎的图标文件。
export function IconCandles({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M8 4v4M8 16v4M16 7v4M16 17v3" />
      <rect x="5.5" y="8" width="5" height="8" rx="1" />
      <rect x="13.5" y="11" width="5" height="6" rx="1" />
    </svg>
  );
}
