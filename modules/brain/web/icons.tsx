// 侧栏与底栏的图标：一张带趋势线的研究卡片。自己画，不借引擎的图标文件。
export function IconResearch({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="3.5" width="16" height="17" rx="2.5" />
      <path d="M7.5 14.5l3-3 2.5 2 3.5-4.5M7.5 17.5h9" />
    </svg>
  );
}
