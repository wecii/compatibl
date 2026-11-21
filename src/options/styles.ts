export const STYLES = `
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#fff;--fg:#1c2024;--mut:#60666d;--bd:#d9dde2;--ac:#3b5bdb;--acfg:#fff;--err:#c92a2a;--ok:#2b8a3e}
@media (prefers-color-scheme:dark){:root{--bg:#14161a;--card:#1d2025;--fg:#e8eaed;--mut:#9aa0a6;--bd:#33373d;--ac:#748ffc;--acfg:#10131a;--err:#ff8787;--ok:#69db7c}}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,-apple-system,sans-serif}
main{max-width:820px;margin:0 auto;padding:24px 16px 64px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:0 0 12px}
section{background:var(--card);border:1px solid var(--bd);border-radius:10px;padding:16px;margin:16px 0}
label{display:block;font-weight:600;margin:10px 0 4px}label.inline{display:inline-flex;gap:6px;align-items:center;font-weight:400;margin:4px 12px 4px 0}
input[type=text],input[type=number],select,textarea{width:100%;box-sizing:border-box;padding:7px 9px;border:1px solid var(--bd);border-radius:6px;background:var(--bg);color:var(--fg);font:inherit}
textarea{min-height:80px}
button{padding:7px 13px;border-radius:6px;border:1px solid var(--bd);background:var(--card);color:var(--fg);font:inherit;cursor:pointer}
button.primary{background:var(--ac);color:var(--acfg);border-color:var(--ac)}button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:2px solid var(--ac);outline-offset:1px}
.mut{color:var(--mut);font-size:13px}.err{color:var(--err)}.ok{color:var(--ok)}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0}.row>*{flex:0 0 auto}.grow{flex:1 1 160px!important}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}
.chip{display:inline-flex;gap:4px;align-items:center;background:var(--bg);border:1px solid var(--bd);border-radius:999px;padding:2px 4px 2px 10px;font-size:13px}
.chip button{border:none;background:none;padding:0 6px;color:var(--mut)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:0 16px}
.notice{border-left:4px solid var(--ac);padding:8px 12px;background:var(--bg);border-radius:4px}
.card{border:1px solid var(--bd);border-radius:8px;padding:4px 12px 10px;margin:10px 0;background:var(--bg)}
`;
