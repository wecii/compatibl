export const STYLES = `
:root{--bg:#f6f7f9;--card:#fff;--fg:#1d2330;--mut:#667085;--bd:#e4e7ec;--ac:#4f46e5;--good:#067647;--warn:#b54708;--bad:#c4320a;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#10131a;--card:#171b24;--fg:#e8ebf2;--mut:#98a2b3;--bd:#2c3340;--ac:#8b85ff;--good:#47cd89;--warn:#fdb022;--bad:#f97066}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:1280px;margin:0 auto;padding:24px 20px 60px}h1{margin:0 0 4px;font-size:22px}.mut{color:var(--mut)}
.bar{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:14px;margin:16px 0}
.bar label{display:flex;flex-direction:column;gap:3px;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--mut)}
.bar .wide{grid-column:span 2}
input,select,button{font:inherit;color:inherit;background:var(--bg);border:1px solid var(--bd);border-radius:8px;padding:6px 8px}
button{cursor:pointer;font-weight:600}button.pri{background:var(--ac);border-color:var(--ac);color:#fff}button:focus-visible,input:focus-visible,select:focus-visible,a:focus-visible{outline:2px solid var(--ac)}
.tools{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:6px 0}
table{width:100%;border-collapse:separate;border-spacing:0;background:var(--card);border:1px solid var(--bd);border-radius:12px;overflow:hidden}
th,td{padding:9px 10px;text-align:left;border-bottom:1px solid var(--bd);vertical-align:top}th{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--mut);background:var(--card);white-space:nowrap}
th button{all:unset;cursor:pointer;font-weight:700}tr.row:hover td{background:color-mix(in srgb,var(--ac) 5%,var(--card))}
.score{font-size:18px;font-weight:700}.s-strong{color:var(--good)}.s-good{color:#3b7a1c}.s-partial{color:var(--warn)}.s-weak{color:var(--mut)}.s-blocked,.s-incompatible{color:var(--bad)}
a.title{font-weight:600;color:var(--fg);text-decoration:none}a.title:hover{color:var(--ac);text-decoration:underline}
.chip{display:inline-block;margin:2px 4px 2px 0;padding:1px 8px;border-radius:999px;background:var(--bg);border:1px solid var(--bd);font-size:12px}
.chip.ok{color:var(--good)}.chip.part{color:var(--warn)}.chip.gap{color:var(--bad)}
.applied{color:var(--good);font-weight:600}.detail td{background:var(--bg)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}.grid h4{margin:6px 0 3px;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--mut)}
.catbar{display:grid;grid-template-columns:110px 1fr 36px;gap:8px;align-items:center;margin:2px 0}.track{height:6px;border-radius:3px;background:var(--bd);overflow:hidden}.fill{height:100%;background:var(--ac)}
ul{margin:2px 0;padding-left:18px}.alert{border:1px solid var(--bad);color:var(--bad);border-radius:8px;padding:6px 10px;margin:6px 0}
.empty{padding:40px;text-align:center;color:var(--mut)}
`;
