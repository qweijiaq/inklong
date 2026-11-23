const HEAD = `
  <path d="M60,34 C82,36 94,52 93,72 C92,91 79,105 60,106 C41,105 28,91 27,72 C26,52 38,36 60,34 Z" fill="#e7c8ac" stroke="#1e1e1a" stroke-width="2.6"/>
  <path d="M25,70 C21,38 36,20 58,21 C81,22 98,40 94,70 C89,63 86,56 82,53 C78,60 71,61 67,57 C63,62 56,62 53,57 C49,61 43,61 39,56 C34,60 28,60 25,70 Z" fill="#3A2A22" stroke="#1e1e1a" stroke-width="2.6" stroke-linejoin="round"/>
`;

const BODY = `
  <path d="M42,138 C37,120 48,112 60,112 C74,112 85,120 81,138 Z" fill="#fbfaf5" stroke="#1e1e1a" stroke-width="2.6"/>
  <path d="M38,114 C38,126 47,132 60,132 C73,132 82,126 82,114" fill="#fbfaf5" stroke="#1e1e1a" stroke-width="2.6"/>
  <path d="M52,110 L60,126 L68,110" fill="#fbfaf5" stroke="#1e1e1a" stroke-width="2.4" stroke-linejoin="round"/>
`;

const POSES = {
  neutral: `${BODY}
    <rect x="52" y="96" width="16" height="16" fill="#d7b08d" stroke="#1e1e1a" stroke-width="2.6"/>
    ${HEAD}
    <path d="M40,62 Q47,58 54,62" fill="none" stroke="#1e1e1a" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M66,62 Q73,58 80,62" fill="none" stroke="#1e1e1a" stroke-width="2.2" stroke-linecap="round"/>
    <ellipse cx="47" cy="73" rx="3.2" ry="4.2" fill="#1e1e1a"/>
    <ellipse cx="73" cy="73" rx="3.2" ry="4.2" fill="#1e1e1a"/>
    <path d="M52,88 Q60,95 68,88" fill="none" stroke="#1e1e1a" stroke-width="2.4" stroke-linecap="round"/>`,

  confused: `${BODY}
    <rect x="52" y="96" width="16" height="16" fill="#d7b08d" stroke="#1e1e1a" stroke-width="2.6"/>
    <g transform="rotate(-4 60 70)">${HEAD}</g>
    <path d="M38,60 Q45,55 52,61" fill="none" stroke="#1e1e1a" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M68,63 Q75,58 82,64" fill="none" stroke="#1e1e1a" stroke-width="2.2" stroke-linecap="round"/>
    <ellipse cx="47" cy="73" rx="3" ry="4" fill="#1e1e1a"/>
    <ellipse cx="73" cy="73" rx="3" ry="4" fill="#1e1e1a"/>
    <path d="M72,86 q-4,4 -8,1 q-4,-3 -8,1" fill="none" stroke="#1e1e1a" stroke-width="2.2" stroke-linecap="round"/>
    <text x="90" y="34" font-size="24" fill="#2f4f9e" font-family="serif" font-weight="700">?</text>`,

  aha: `
    <g stroke="#E0A030" stroke-width="2.2" stroke-linecap="round">
      <path d="M60,20 L60,12"/><path d="M38,28 L32,22"/><path d="M82,28 L88,22"/>
      <path d="M26,46 L18,44"/><path d="M94,46 L102,44"/>
    </g>
    <circle cx="60" cy="40" r="12" fill="#e1e6f3" stroke="#1e1e1a" stroke-width="2.2"/>
    <path d="M54,51 h12 v5 h-12 z" fill="#d7d4c9" stroke="#1e1e1a" stroke-width="1.8"/>
    <path d="M60,39 L60,45 M56,39 q4,-5 8,0" fill="none" stroke="#1e1e1a" stroke-width="1.6"/>
    ${BODY}
    <rect x="52" y="96" width="16" height="16" fill="#d7b08d" stroke="#1e1e1a" stroke-width="2.6"/>
    ${HEAD}
    <path d="M38,60 Q45,56 52,60" fill="none" stroke="#1e1e1a" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M68,60 Q75,56 82,60" fill="none" stroke="#1e1e1a" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="47" cy="74" r="4.6" fill="#fbfaf5" stroke="#1e1e1a" stroke-width="1.8"/>
    <circle cx="73" cy="74" r="4.6" fill="#fbfaf5" stroke="#1e1e1a" stroke-width="1.8"/>
    <circle cx="47" cy="74" r="2" fill="#1e1e1a"/><circle cx="73" cy="74" r="2" fill="#1e1e1a"/>
    <ellipse cx="60" cy="89" rx="5.5" ry="6.5" fill="#2f4f9e" stroke="#1e1e1a" stroke-width="2"/>`,

  point: `${BODY}
    <path d="M81,124 C94,116 106,114 116,112" fill="none" stroke="#1e1e1a" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M116,112 L123,110" stroke="#2f4f9e" stroke-width="3" stroke-linecap="round"/>
    <rect x="52" y="96" width="16" height="16" fill="#d7b08d" stroke="#1e1e1a" stroke-width="2.6"/>
    <g transform="rotate(3 60 70)">${HEAD}</g>
    <path d="M37,63 Q45,59 53,63" fill="none" stroke="#1e1e1a" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M67,63 Q75,59 83,63" fill="none" stroke="#1e1e1a" stroke-width="2.2" stroke-linecap="round"/>
    <ellipse cx="47" cy="74" rx="3.2" ry="4.2" fill="#1e1e1a"/>
    <ellipse cx="73" cy="74" rx="3.2" ry="4.2" fill="#1e1e1a"/>
    <path d="M52,89 Q60,95 68,89" fill="none" stroke="#1e1e1a" stroke-width="2.4" stroke-linecap="round"/>`,

  shrug: `
    <path d="M42,130 C34,118 32,112 28,104" fill="none" stroke="#1e1e1a" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M78,130 C86,118 88,112 92,104" fill="none" stroke="#1e1e1a" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M22,98 q6,-6 12,0 q-2,6 -6,7 q-5,-1 -6,-7 Z" fill="#e7c8ac" stroke="#1e1e1a" stroke-width="2"/>
    <path d="M98,98 q-6,-6 -12,0 q2,6 6,7 q5,-1 6,-7 Z" fill="#e7c8ac" stroke="#1e1e1a" stroke-width="2"/>
    <path d="M46,136 C42,122 52,114 60,114 C70,114 80,122 76,136 Z" fill="#fbfaf5" stroke="#1e1e1a" stroke-width="2.4"/>
    <rect x="52" y="96" width="16" height="16" fill="#d7b08d" stroke="#1e1e1a" stroke-width="2.6"/>
    ${HEAD}
    <path d="M38,64 Q45,60 52,64" fill="none" stroke="#1e1e1a" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M68,64 Q75,60 82,64" fill="none" stroke="#1e1e1a" stroke-width="2.2" stroke-linecap="round"/>
    <ellipse cx="47" cy="74" rx="3.2" ry="4.2" fill="#1e1e1a"/>
    <ellipse cx="73" cy="74" rx="3.2" ry="4.2" fill="#1e1e1a"/>
    <path d="M52,90 q8,-3 16,0" fill="none" stroke="#1e1e1a" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M92,40 q4,6 0,10" fill="none" stroke="#6E9DC0" stroke-width="2.4" stroke-linecap="round"/>`,
};

export const IP_POSES = Object.keys(POSES);

const FULL_BODY = `
  <ellipse cx="80" cy="201" rx="38" ry="5" fill="#E3DAC2" opacity=".85"/>
  <path d="M62,176 L60,195" stroke="#4A453C" stroke-width="9" stroke-linecap="round"/>
  <path d="M98,176 L100,195" stroke="#4A453C" stroke-width="9" stroke-linecap="round"/>
  <path d="M53,199 q7,-4 14,0" fill="none" stroke="#1e1e1a" stroke-width="2.6" stroke-linecap="round"/>
  <path d="M93,199 q7,-4 14,0" fill="none" stroke="#1e1e1a" stroke-width="2.6" stroke-linecap="round"/>
  <path d="M50,136 C47,121 63,113 80,113 C97,113 113,121 110,136 L114,172 C114,175 111,177 108,177 L52,177 C49,177 46,175 46,172 Z" fill="#fbfaf5" stroke="#1e1e1a" stroke-width="2.8" stroke-linejoin="round"/>
  <path d="M48,172 L112,172" stroke="#1e1e1a" stroke-width="1.4" opacity=".45"/>
  <path d="M53,139 C51,152 51,164 53,171" fill="none" stroke="#1e1e1a" stroke-width="1.4" opacity=".4"/>
  <path d="M107,139 C109,152 109,164 107,171" fill="none" stroke="#1e1e1a" stroke-width="1.4" opacity=".4"/>
  <path d="M56,114 C56,128 66,135 80,135 C94,135 104,128 104,114" fill="#fbfaf5" stroke="#1e1e1a" stroke-width="3" stroke-linejoin="round"/>
  <path d="M70,132 L80,151 L90,132" fill="#fbfaf5" stroke="#1e1e1a" stroke-width="2.8" stroke-linejoin="round"/>
  <path d="M80,144 L80,171" stroke="#1e1e1a" stroke-width="1.4" opacity=".4"/>
  <path d="M57,154 h14 v10 h-14" fill="none" stroke="#1e1e1a" stroke-width="1.4" opacity=".45"/>
  <rect x="71" y="99" width="18" height="18" fill="#d7b08d" stroke="#1e1e1a" stroke-width="2.8"/>
  <ellipse cx="43" cy="70" rx="5" ry="7" fill="#e7c8ac" stroke="#1e1e1a" stroke-width="2.8"/>
  <ellipse cx="117" cy="70" rx="5" ry="7" fill="#e7c8ac" stroke="#1e1e1a" stroke-width="2.8"/>
  <path d="M80,29 C103,31 116,48 115,69 C114,89 100,104 80,105 C60,104 46,89 45,69 C44,48 57,31 80,29 Z" fill="#e7c8ac" stroke="#1e1e1a" stroke-width="2.8"/>
  <path d="M44,68 C39,34 55,15 78,16 C102,17 120,36 116,68 C111,61 108,53 104,50 C100,57 93,58 89,54 C85,59 78,59 75,54 C71,58 65,58 61,53 C56,57 50,57 47,64 Z" fill="#3A2A22" stroke="#1e1e1a" stroke-width="2.8" stroke-linejoin="round"/>
  <path d="M64,20 C61,13 57,10 53,9" fill="none" stroke="#1e1e1a" stroke-width="2.4" stroke-linecap="round"/>
  <path d="M78,17 C77,10 78,6 81,3" fill="none" stroke="#1e1e1a" stroke-width="2.4" stroke-linecap="round"/>
  <path d="M56,63 Q63,58 70,62" fill="none" stroke="#1e1e1a" stroke-width="2.4" stroke-linecap="round"/>
  <path d="M90,62 Q97,58 104,63" fill="none" stroke="#1e1e1a" stroke-width="2.4" stroke-linecap="round"/>
  <ellipse cx="66" cy="73" rx="3.4" ry="4.4" fill="#1e1e1a"/>
  <ellipse cx="94" cy="73" rx="3.4" ry="4.4" fill="#1e1e1a"/>
  <circle cx="67.4" cy="71.4" r="1" fill="#fbfaf5"/>
  <circle cx="95.4" cy="71.4" r="1" fill="#fbfaf5"/>
  <path d="M80,80 q2,4 -1,5" fill="none" stroke="#1e1e1a" stroke-width="2" stroke-linecap="round"/>
  <path d="M72,90 Q80,97 88,90" fill="none" stroke="#1e1e1a" stroke-width="2.6" stroke-linecap="round"/>
  <ellipse cx="54" cy="84" rx="6" ry="3.4" fill="#E8A08A" opacity=".3"/>
  <ellipse cx="106" cy="84" rx="6" ry="3.4" fill="#E8A08A" opacity=".3"/>
`;

export function renderIPFull(size = 190) {
  const h = Math.round((size * 210) / 160);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 210" width="${size}" height="${h}" class="ip ip-full" role="img" aria-label="IP">${FULL_BODY}</svg>`;
}

export function renderIP(pose = 'neutral', size = 120) {
  if (!POSES[pose]) throw new Error(`未知 IP 姿态：${pose}`);
  const h = Math.round((size * 150) / 130);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 130 150" width="${size}" height="${h}" class="ip ip-${pose}" role="img" aria-label="IP ${pose}">${POSES[pose]}</svg>`;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function renderIPInline(pose, text, size = 84) {
  return `<span class="ip-say">${renderIP(pose, size)}<span class="ip-bubble">${esc(text)}</span></span>`;
}
