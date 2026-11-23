const YEAR = /\b(\d{4})\b/g;

function yearsIn(value) {
  return [...String(value || '').matchAll(YEAR)].map((m) => Number(m[1]));
}

function firstYear(value) {
  return yearsIn(value)[0] || null;
}

export function checkTrajectory(trajectory) {
  const stops = trajectory?.stops || [];
  const issues = [];
  const rangeYears = yearsIn(trajectory?.range);
  const rangeStart = rangeYears[0] || null;
  const rangeEnd = rangeYears.length > 1 ? rangeYears[rangeYears.length - 1] : null;
  const stopYears = stops.map((s) => firstYear(s.date));
  const birth = stopYears.find(Boolean) || null;

  if (rangeStart && stopYears[0] && Math.abs(rangeStart - stopYears[0]) > 1) {
    issues.push({ stop: 1, message: `时间范围从 ${rangeStart} 开始，但第一站写的是 ${stopYears[0]}。` });
  }
  const lastYear = [...stopYears].reverse().find(Boolean) || null;
  if (rangeEnd && lastYear && Math.abs(rangeEnd - lastYear) > 1) {
    issues.push({ stop: stops.length, message: `时间范围到 ${rangeEnd} 结束，但最后一站写的是 ${lastYear}。` });
  }

  let previous = null;
  stops.forEach((stop, i) => {
    const year = stopYears[i];
    const label = stop.title || `第 ${i + 1} 站`;
    if (year && rangeStart && year < rangeStart - 1) {
      issues.push({ stop: i + 1, message: `${label} 的年份 ${year} 早于整条线的起点 ${rangeStart}。` });
    }
    if (year && rangeEnd && year > rangeEnd + 1) {
      issues.push({ stop: i + 1, message: `${label} 的年份 ${year} 晚于整条线的终点 ${rangeEnd}。` });
    }
    if (year && previous && year < previous - 1) {
      issues.push({ stop: i + 1, message: `${label} 的年份 ${year} 早于上一站 ${previous}，确认是否需要倒叙。` });
    }
    if (year) previous = Math.max(previous || 0, year);

    const ageMatch = String(stop.number || '').match(/(\d{1,3})\s*岁/);
    if (ageMatch && birth && year) {
      const expected = year - birth;
      const age = Number(ageMatch[1]);
      if (Math.abs(age - expected) > 2) {
        issues.push({
          stop: i + 1,
          message: `${label} 写 ${age} 岁，但 ${birth}—${year} 之间只有 ${expected} 年；请统一周岁/虚岁。`,
        });
      }
    }
  });

  return {
    ok: issues.length === 0,
    issues,
  };
}
