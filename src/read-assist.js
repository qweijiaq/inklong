/**
 * 长页面共用的阅读辅助：打印 / 存 PDF + 回到顶部。
 * 三类输出页（报告 / 长文 / 轨迹）都用同一份标记与脚本，样式各自写在自己的 CSS 里。
 */
export function readAssistHtml({ printLabel = '打印 / 存 PDF' } = {}) {
  return `<div class="read-assist">
  <button type="button" class="read-assist__print" data-print>${printLabel}</button>
  <button type="button" class="read-assist__top" data-top hidden aria-label="回到顶部">↑</button>
</div>`;
}

export const readAssistScript = `
  const assist = document.querySelector('.read-assist');
  if (assist) {
    const top = assist.querySelector('[data-top]');
    assist.querySelector('[data-print]')?.addEventListener('click', () => window.print());
    const onScroll = () => { if (top) top.hidden = scrollY < innerHeight * 0.9; };
    addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    top?.addEventListener('click', () => scrollTo({ top: 0, behavior: 'smooth' }));
  }`;
