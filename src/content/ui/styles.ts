export const CSS = `
:host{all:initial}
*{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
.root{--bg:#fff;--fg:#1d2330;--mut:#667085;--bd:#e4e7ec;--card:#f7f8fa;--ac:#4f46e5;--good:#12805c;--warn:#b54708;--bad:#c4320a;
  --s-strong:#067647;--s-good:#3b7a1c;--s-partial:#b54708;--s-weak:#667085;--s-blocked:#c4320a;color:var(--fg);font-size:13px;line-height:1.45}
@media (prefers-color-scheme:dark){.root{--bg:#171b24;--fg:#e8ebf2;--mut:#98a2b3;--bd:#2c3340;--card:#1f2430;--ac:#8b85ff;--good:#47cd89;--warn:#fdb022;--bad:#f97066;
  --s-strong:#47cd89;--s-good:#85c85a;--s-partial:#fdb022;--s-weak:#98a2b3;--s-blocked:#f97066}}
.badge{display:inline-flex;align-items:center;gap:6px;margin:4px 6px 4px 0;padding:2px 9px;border-radius:999px;border:1px solid var(--bd);background:var(--bg);
  color:var(--fg);font-size:12px;font-weight:600;cursor:pointer;line-height:1.6;white-space:nowrap}
.badge:hover,.badge:focus-visible{border-color:var(--ac);outline:none;box-shadow:0 0 0 2px color-mix(in srgb,var(--ac) 30%,transparent)}
.dot{width:8px;height:8px;border-radius:50%;background:var(--mut)}
.s-strong .dot{background:var(--s-strong)}.s-good .dot{background:var(--s-good)}.s-partial .dot{background:var(--s-partial)}
.s-weak .dot{background:var(--s-weak)}.s-blocked .dot,.s-incompatible .dot{background:var(--s-blocked)}.s-failed .dot{background:var(--bad)}
.s-analyzing .dot,.s-queued .dot{background:var(--ac);animation:p 1s infinite}@keyframes p{50%{opacity:.25}}
.pop{position:absolute;z-index:2147483000;width:340px;max-width:92vw;background:var(--bg);border:1px solid var(--bd);border-radius:12px;padding:12px 14px;
  box-shadow:0 12px 32px rgba(16,24,40,.22)}
.wrap{display:inline-block;position:relative}
.panel{position:fixed;top:72px;right:0;z-index:2147483000;width:360px;max-width:92vw;max-height:calc(100vh - 96px);display:flex;flex-direction:column;
  background:var(--bg);border:1px solid var(--bd);border-right:0;border-radius:14px 0 0 14px;box-shadow:-8px 8px 30px rgba(16,24,40,.18);transition:transform .2s}
.panel.closed{transform:translateX(calc(100% - 34px))}
.tab{position:absolute;left:-1px;top:14px;transform:translateX(-100%);writing-mode:vertical-rl;background:var(--ac);color:#fff;border:0;padding:10px 6px;
  border-radius:8px 0 0 8px;font-weight:600;font-size:12px;cursor:pointer}
.panel.closed .tab{transform:translateX(0);left:0;border-radius:8px 0 0 8px}
.body{overflow:auto;padding:14px 16px 16px}
h3{margin:0 0 2px;font-size:14px}h4{margin:14px 0 4px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--mut)}
.score{display:flex;align-items:baseline;gap:8px}.num{font-size:34px;font-weight:700}.lab{font-weight:600}
.s-strong .num,.s-strong .lab{color:var(--s-strong)}.s-good .num,.s-good .lab{color:var(--s-good)}.s-partial .num,.s-partial .lab{color:var(--s-partial)}
.s-weak .num{color:var(--s-weak)}.s-blocked .num,.s-blocked .lab,.s-incompatible .num,.s-incompatible .lab{color:var(--s-blocked)}
.mut{color:var(--mut);font-size:12px}
.bar{display:grid;grid-template-columns:110px 1fr 38px;gap:8px;align-items:center;margin:3px 0}
.track{height:6px;border-radius:3px;background:var(--card);overflow:hidden}.fill{height:100%;background:var(--ac)}
ul{margin:2px 0;padding-left:18px}li{margin:2px 0}
.chip{display:inline-block;margin:2px 4px 2px 0;padding:1px 8px;border-radius:999px;background:var(--card);font-size:12px}
.chip.ok{color:var(--good)}.chip.part{color:var(--warn)}.chip.gap{color:var(--bad)}
.alert{background:color-mix(in srgb,var(--bad) 12%,var(--bg));border:1px solid var(--bad);color:var(--bad);border-radius:8px;padding:6px 10px;margin:8px 0}
.btn{border:1px solid var(--bd);background:var(--card);color:var(--fg);border-radius:8px;padding:5px 12px;font-weight:600;cursor:pointer;font-size:12px}
.btn.pri{background:var(--ac);border-color:var(--ac);color:#fff}.btn:focus-visible{outline:2px solid var(--ac)}
.row{display:flex;gap:8px;margin-top:10px}
details{margin-top:10px}summary{cursor:pointer;font-weight:600;color:var(--mut)}
.lpanel{position:fixed;top:72px;left:0;z-index:2147483000;width:320px;max-width:88vw;max-height:calc(100vh - 96px);display:flex;flex-direction:column;
  background:var(--bg);border:1px solid var(--bd);border-left:0;border-radius:0 14px 14px 0;box-shadow:8px 8px 30px rgba(16,24,40,.18);transition:transform .2s}
.lpanel.closed{transform:translateX(calc(-100% + 34px))}
.lpanel .tab{left:auto;right:-1px;transform:translateX(100%);border-radius:0 8px 8px 0}
.lpanel.closed .tab{transform:translateX(100%)}
.item{display:grid;grid-template-columns:48px 1fr;gap:8px;align-items:center;width:100%;text-align:left;border:1px solid var(--bd);background:var(--card);color:var(--fg);
  border-radius:10px;padding:7px 9px;margin:6px 0;cursor:pointer;font-size:12px}
.item:hover,.item:focus-visible{border-color:var(--ac);outline:none}.item[disabled]{opacity:.6;cursor:default}
.item .sc{font-size:16px;font-weight:700}.item .t{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.item.s-strong .sc{color:var(--s-strong)}.item.s-good .sc{color:var(--s-good)}.item.s-partial .sc{color:var(--s-partial)}.item.s-weak .sc{color:var(--s-weak)}.item.s-blocked .sc{color:var(--s-blocked)}
pre.pre{white-space:pre-wrap;word-break:break-word;max-height:260px;overflow:auto;background:var(--card);border:1px solid var(--bd);border-radius:8px;padding:8px;margin:4px 0;font:11px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;user-select:text}
dl{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;margin:6px 0}dt{color:var(--mut)}dd{margin:0}
`;
