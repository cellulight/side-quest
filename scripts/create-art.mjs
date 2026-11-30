// rebuild the original vector illustrations and the fallback game landscape

import fs from 'node:fs';
const head = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 300">
    <defs>
      <linearGradient id="top" x2=".7" y2="1">
        <stop stop-color="#f0f0e9"/>
        <stop offset="1" stop-color="#aaaeb6"/>
      </linearGradient>
      <linearGradient id="dark" x2=".4" y2="1">
        <stop stop-color="#4c5059"/>
        <stop offset="1" stop-color="#171a20"/>
      </linearGradient>
      <linearGradient id="purple" x2=".7" y2="1">
        <stop stop-color="#a798ea"/>
        <stop offset="1" stop-color="#594c9a"/>
      </linearGradient>
      <filter id="shadow">
        <feGaussianBlur stdDeviation="12"/>
      </filter>
    </defs>
    <ellipse cx="244" cy="253" rx="157" ry="16" fill="#000" opacity=".4" filter="url(#shadow)"/>
`;
// each console body uses the shared gradients and shadow above
const graphics = {
  snes: `
  <path d="M65 118L265 64 413 118 209 181Z" fill="url(#top)"/>
  <path d="M65 118L209 181 413 118 413 188 209 251 65 184Z" fill="#a7aab5"/>
  <path d="M65 118L209 181 209 251 65 184Z" fill="#c6c8ce"/>
  <path d="M104 113L260 72 370 115 213 160Z" fill="#dce0df"/>
  <path d="M163 107L264 82 320 103 215 132Z" fill="#626271"/>
  <path d="M168 106L263 84 311 102 215 127Z" fill="#363540"/>
  <path d="M207 145L240 136 266 146 234 156Z" fill="#8c7ac3"/>
  <path d="M122 117L145 111 172 121 148 128Z" fill="#706292"/>
  <path d="M147 135L170 129 196 140 173 147Z" fill="#a495c7"/>
  <path d="M84 166L129 186 129 204 84 184Z" fill="#383b43"/>
  <path d="M146 193L190 212 190 230 146 210Z" fill="#383b43"/>
  <circle cx="79" cy="151" r="3" fill="#f98060"/>
  <path d="M222 199L399 144M222 207L399 152M222 215L399 160" stroke="#828691" stroke-width="3"/>
`,
  n64: `
  <path d="M76 145Q80 104 141 90L269 65Q330 67 390 114L417 178 216 238 68 183Z" fill="url(#dark)"/>
  <path d="M76 145L216 204 417 145 417 187 216 248 68 190Z" fill="#292d33"/>
  <path d="M171 109L278 83 328 103 221 133Z" fill="#1a1d22"/>
  <path d="M177 108L277 86 319 103 221 127Z" fill="#60636c"/>
  <path d="M138 147L173 137 195 147 160 157Z" fill="#585c66"/>
  <path d="M280 153L314 144 332 154 298 165Z" fill="#60646c"/>
  <path d="M189 155L229 146 248 154 207 165Z" fill="#1e232a"/>
  <g fill="#080c10" stroke="#696d70" stroke-width="3">
    <ellipse cx="100" cy="179" rx="11" ry="13"/>
    <ellipse cx="136" cy="194" rx="11" ry="13"/>
    <ellipse cx="173" cy="208" rx="11" ry="13"/>
    <ellipse cx="206" cy="222" rx="9" ry="12"/>
  </g>
  <path d="M341 126L357 122 357 140 341 145Z" fill="#86b45e"/>
  <circle cx="89" cy="157" r="3" fill="#eb5d4c"/>
`,
  gamecube: `
  <path d="M139 71L265 39 371 85 243 120Z" fill="#ab9be9"/>
  <path d="M139 71L243 120 243 254 139 205Z" fill="url(#purple)"/>
  <path d="M243 120L371 85 371 217 243 254Z" fill="#56488f"/>
  <ellipse cx="254" cy="80" rx="70" ry="26" transform="rotate(5 254 80)" fill="#302c41"/>
  <ellipse cx="254" cy="80" rx="36" ry="14" transform="rotate(5 254 80)" fill="#8171ad"/>
  <path d="M300 57Q367 26 396 61L396 151" fill="none" stroke="#282535" stroke-width="12"/>
  <path d="M158 139L226 169 226 223 158 191Z" fill="#d8d2e5"/>
  <g fill="#282535">
    <ellipse cx="171" cy="163" rx="7" ry="9"/>
    <ellipse cx="187" cy="170" rx="7" ry="9"/>
    <ellipse cx="202" cy="177" rx="7" ry="9"/>
    <ellipse cx="217" cy="184" rx="6" ry="9"/>
  </g>
  <path d="M270 159L349 138M270 167L349 146M270 175L349 154M270 183L349 162M270 191L349 170" stroke="#302740" stroke-width="4"/>
  <circle cx="165" cy="120" r="4" fill="#f1a55e"/>
`,
  ps2: `
  <path d="M73 130L278 69 407 112 202 176Z" fill="#363b48"/>
  <path d="M73 130L202 176 407 112 407 193 202 254 73 210Z" fill="#161b27"/>
  <path d="M73 145L202 190 407 129M73 158L202 204 407 143M73 173L202 218 407 157M73 187L202 232 407 171" stroke="#424954" stroke-width="5"/>
  <path d="M95 158L168 184 168 207 95 181Z" fill="#090b10"/>
  <path d="M218 191L386 142 386 164 218 212Z" fill="#0a0d14"/>
  <path d="M231 132L264 123 264 140 278 136M286 117L312 109 312 119 286 135 313 127" fill="none" stroke="#5e8ad9" stroke-width="3"/>
  <circle cx="386" cy="183" r="3" fill="#7cdfa2"/>
`,
  xbox: `
  <path d="M68 130L269 67 416 120 211 188Z" fill="#30382f"/>
  <path d="M68 130L211 188 416 120 416 188 211 251 68 193Z" fill="#1d251d"/>
  <path d="M96 125L125 116 216 144 341 94 376 107 273 156 383 143 410 155 271 192 244 183 179 203 148 190 203 169Z" fill="#3b4438" transform="translate(0 -11)"/>
  <ellipse cx="244" cy="126" rx="43" ry="19" fill="#99c64d"/>
  <ellipse cx="244" cy="126" rx="31" ry="13" fill="#769b3d"/>
  <path d="M227 116L261 134M257 114L230 137" stroke="#28351f" stroke-width="4"/>
  <path d="M83 163L193 207" stroke="#060a06" stroke-width="5"/>
  <g fill="#0b110b">
    <ellipse cx="92" cy="191" rx="8" ry="9"/>
    <ellipse cx="120" cy="202" rx="8" ry="9"/>
    <ellipse cx="151" cy="215" rx="8" ry="9"/>
    <ellipse cx="181" cy="228" rx="8" ry="9"/>
  </g>
  <path d="M234 206L393 158M234 215L393 167M234 224L393 176" stroke="#414b3c" stroke-width="3"/>
`,
  pc: `
  <path d="M146 58L247 30 342 68 237 99Z" fill="#596370"/>
  <path d="M146 58L237 99 237 257 146 214Z" fill="#29323d"/>
  <path d="M237 99L342 68 342 226 237 257Z" fill="#161f28"/>
  <path d="M157 78L225 109 225 234 157 204Z" fill="#15262e" stroke="#536672" stroke-width="2"/>
  <g fill="none" stroke="#bded8b" stroke-width="5">
    <ellipse cx="190" cy="134" rx="23" ry="29" transform="rotate(-17 190 134)"/>
    <ellipse cx="190" cy="192" rx="23" ry="29" transform="rotate(-17 190 192)"/>
  </g>
  <g fill="#446456">
    <ellipse cx="190" cy="134" rx="8" ry="10"/>
    <ellipse cx="190" cy="192" rx="8" ry="10"/>
  </g>
  <path d="M256 121L323 101M256 129L323 109M256 137L323 117" stroke="#394753" stroke-width="3"/>
  <circle cx="319" cy="88" r="3" fill="#b8ed85"/>
  <path d="M281 165L266 190 280 185 277 213 303 176 287 181 292 163Z" fill="#b8ed85"/>
`,
};
fs.mkdirSync('public/art', { recursive: true });
for (const [id, body] of Object.entries(graphics))
  fs.writeFileSync(`public/art/${id}.svg`, head + body + '</svg>');
// draw the background from the sky toward the foreground figure
const scene = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 800">
    <defs>
      <linearGradient id="sky" x2="0" y2="1">
        <stop stop-color="#7d9180"/>
        <stop offset=".55" stop-color="#b2b99c"/>
        <stop offset="1" stop-color="#d3bc82"/>
      </linearGradient>
      <linearGradient id="grass" x2=".3" y2="1">
        <stop stop-color="#718b49"/>
        <stop offset="1" stop-color="#1a382e"/>
      </linearGradient>
      <radialGradient id="sun">
        <stop stop-color="#fce3a0" stop-opacity=".8"/>
        <stop offset="1" stop-color="#fce3a0" stop-opacity="0"/>
      </radialGradient>
      <filter id="blur">
        <feGaussianBlur stdDeviation="5"/>
      </filter>
    </defs>
    <path fill="url(#sky)" d="M0 0H1600V800H0Z"/>
    <circle cx="1130" cy="250" r="275" fill="url(#sun)"/>
    <circle cx="1130" cy="250" r="49" fill="#e9d8a1" opacity=".8"/>
    <g fill="#667f73" opacity=".45">
      <path d="M0 390L130 250 250 340 400 180 580 395 720 300 920 450H0Z"/>
      <path d="M860 420L1010 280 1080 325 1230 180 1450 390 1600 290V570H860Z"/>
    </g>
    <path d="M0 510Q250 310 510 410T950 450Q1250 300 1600 420V800H0Z" fill="#6b845d"/>
    <path d="M0 600Q280 420 590 500T1150 490Q1400 420 1600 500V800H0Z" fill="url(#grass)"/>
    <path d="M910 800Q920 690 1120 590T1250 480Q1090 540 1020 555Q790 635 790 800Z" fill="#b8ab7a" opacity=".6"/>
    <g fill="#3d5947">
      <path d="M1240 443V326H1270V302H1292V326H1312V290H1330V320H1360V271H1378V320H1402V342H1425V443Z"/>
      <path d="M1258 310L1278 270 1303 312ZM1344 275L1369 231 1394 275Z"/>
      <path d="M1394 329L1414 296 1433 329Z"/>
    </g>
    <path d="M0 750Q290 580 560 680T950 770Q1200 640 1600 690V800H0Z" fill="#163b2c"/>
    <g transform="translate(1030 594)" fill="#152d22">
      <path d="M0 21L11 -25 24 -34 32 -17 35 22Z"/>
      <circle cx="20" cy="-41" r="11"/>
      <path d="M10 -47L17 -69 44 -37 24 -37Z"/>
      <path d="M7 18L0 56 10 58 22 21 28 59 38 58 33 15Z"/>
      <path d="M-2 -12L-17 30 -9 34 11 0Z"/>
      <path d="M29 -15L49 7 44 15 25 1Z"/>
      <path d="M44 -13L49 -14 43 58 38 57Z"/>
    </g>
    <g fill="#9da566" opacity=".7">
      <circle cx="1260" cy="678" r="2"/>
      <circle cx="1160" cy="736" r="2"/>
      <circle cx="1470" cy="652" r="3"/>
      <circle cx="788" cy="733" r="2"/>
    </g>
  </svg>
`;
fs.writeFileSync('public/art/quest-landscape.svg', scene);
