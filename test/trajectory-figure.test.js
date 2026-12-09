import test from 'node:test';
import assert from 'node:assert/strict';

import { renderTrajectoryFigureSvg } from '../src/trajectory.js';
import {
  layoutRoute,
  layoutRelations,
  checkTextOverlap,
  minTextNodeGap,
} from '../src/trajectory-figure-layout.js';

function cubicAt(seg, t) {
  const u = 1 - t;
  return {
    x: u * u * u * seg.x0 + 3 * u * u * t * seg.x1 + 3 * u * t * t * seg.x2 + t * t * t * seg.x3,
    y: u * u * u * seg.y0 + 3 * u * u * t * seg.y1 + 3 * u * t * t * seg.y2 + t * t * t * seg.y3,
  };
}

test('路线图箭头落在贝塞尔曲线上，而不是两点弦上', () => {
  const fig = {
    type: 'route',
    title: '测试路线',
    points: ['甲', '乙', '丙', '丁', '戊'].map((name, i) => ({ name, year: `108${4 + i}` })),
  };
  const svg = renderTrajectoryFigureSvg(fig);
  const d = svg.match(/<path d="([^"]+)" fill="none" stroke="var\(--accent\)"/)[1];
  const m = d.match(/M([\d.]+),([\d.]+)/);
  let p0 = { x: Number(m[1]), y: Number(m[2]) };
  const segs = [...d.matchAll(/C([\d.]+),([\d.]+) ([\d.]+),([\d.]+) ([\d.]+),([\d.]+)/g)].map((mm) => {
    const [x1, y1, x2, y2, x3, y3] = mm.slice(1).map(Number);
    const seg = { x0: p0.x, y0: p0.y, x1, y1, x2, y2, x3, y3 };
    p0 = { x: x3, y: y3 };
    return seg;
  });
  const arrows = [...svg.matchAll(/translate\(([\d.]+),([\d.]+)\)/g)].map((mm) => ({ x: Number(mm[1]), y: Number(mm[2]) }));
  assert.equal(arrows.length, segs.length, '每段曲线都应有一个箭头');
  segs.forEach((seg, i) => {
    // 采样整段，箭头中心到曲线的最近距离应远小于到弦中点的偏离
    let best = Infinity;
    for (let k = 0; k <= 40; k += 1) {
      const p = cubicAt(seg, k / 40);
      best = Math.min(best, Math.hypot(p.x - arrows[i].x, p.y - arrows[i].y));
    }
    assert.ok(best < 3, `第 ${i + 1} 段箭头偏离曲线 ${best.toFixed(1)}px`);
    const chordMid = { x: (seg.x0 + seg.x3) / 2, y: (seg.y0 + seg.y3) / 2 };
    // 箭头不应是简单地放在弦中点（除非曲线恰好退化成直线）
    assert.ok(Math.hypot(chordMid.x - arrows[i].x, chordMid.y - arrows[i].y) > 0.5, '箭头仍按弦中点摆放');
  });
});

test('路线图文字与节点圆保持净距、互不压盖', () => {
  for (const count of [3, 5, 8]) {
    const points = Array.from({ length: count }, (_, i) => ({ name: `站点${i + 1}`, year: `11${String(20 + i).padStart(2, '0')}` }));
    const layout = layoutRoute({ points });
    assert.equal(checkTextOverlap(layout).length, 0, `${count} 节点路线图存在文字重叠`);
    const gap = minTextNodeGap(layout);
    assert.ok(gap != null && gap >= 6, `${count} 节点路线图文字贴节点，净距 ${gap?.toFixed(1)}`);
  }
});

test('关系图文字与节点圆保持净距、长边标签自动收敛', () => {
  const names = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛'];
  const fig = {
    type: 'relations',
    nodes: names.map((name) => ({ name, note: '一段较长的关系说明' })),
    edges: names.slice(1).map((n) => ({ from: '甲', to: n, label: '这是一段很长的连线标签' })),
  };
  const layout = layoutRelations(fig);
  assert.equal(checkTextOverlap(layout).length, 0, '关系图存在文字重叠');
  const gap = minTextNodeGap(layout);
  assert.ok(gap != null && gap >= 6, `关系图文字贴节点，净距 ${gap?.toFixed(1)}`);
  // 长标签要么缩短，要么整条放弃（留空），不应原样保留超长文本
  for (const e of layout.edges) {
    assert.ok(Array.from(e.label).length <= 6, `边标签未收敛：${e.label}`);
  }
});

// —— 音视频取材：短链解析回归 ——
import { expandShortUrl, detectPlatform } from '../src/videofetch.js';

test('普通长链不会被短链解析改动', async () => {
  const u = 'https://www.bilibili.com/video/BV1xx411c7mD';
  assert.equal(await expandShortUrl(u), u);
  assert.equal(await expandShortUrl('not-a-url'), 'not-a-url');
});

test('平台识别覆盖短链域名', () => {
  assert.equal(detectPlatform('https://xhslink.com/o/abc'), 'xiaohongshu');
  assert.equal(detectPlatform('https://b23.tv/abc'), 'bilibili');
  assert.equal(detectPlatform('https://v.douyin.com/abc'), 'douyin');
  assert.equal(detectPlatform('https://youtu.be/abc'), 'youtube');
});

// —— 模型 JSON 输出容错 ——
import { parseJSON } from '../src/pipeline/schema.js';

test('parseJSON 修复常见模型 JSON 毛病', () => {
  // 属性名缺前引号
  const a = '{"concepts":[{"name":"参数", definition":"作者认为"}]}';
  assert.equal(parseJSON(a).concepts[0].definition, '作者认为');
  // 属性名完全无引号
  const b = '{a:1,b:[1,2]}';
  assert.deepEqual(parseJSON(b), { a: 1, b: [1, 2] });
  // 尾逗号
  assert.deepEqual(parseJSON('{"a":1,"b":[1,2,],}'), { a: 1, b: [1, 2] });
  // 中文引号
  assert.equal(parseJSON('{"s":"他“认为”重要"}').s.includes('认为'), true);
  // 正常 JSON 不受影响
  assert.deepEqual(parseJSON('{"x":1,"y":"z"}'), { x: 1, y: 'z' });
});
