export const STYLES = `
:root{--bg:#f6f7f9;--card:#fff;--fg:#1d2330;--mut:#667085;--bd:#e4e7ec;--ac:#4f46e5;--good:#067647;--warn:#b54708;--bad:#c4320a;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#10131a;--card:#171b24;--fg:#e8ebf2;--mut:#98a2b3;--bd:#2c3340;--ac:#8b85ff;--good:#47cd89;--warn:#fdb022;--bad:#f97066}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:1280px;margin:0 auto;padding:24px 20px 60px}h1{margin:0 0 4px;font-size:22px}.mut{color:var(--mut)}
.bar{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:14px;margin:16px 0}
.bar label{display:flex;flex-direction:column;gap:3px;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--mut)}
.bar .wide{grid-column:span 2}
.review-panel{background:var(--card);border:1px solid var(--bd);border-radius:12px;margin:16px 0;overflow:hidden}.review-toggle{all:unset;box-sizing:border-box;cursor:pointer;display:flex;justify-content:space-between;align-items:center;width:100%;padding:13px 15px;font-weight:700}.review-content{padding:0 15px 14px}.review-stage{border-top:1px solid var(--bd);padding:10px 0}.review-stage h2{font-size:13px;margin:0 0 8px}.review-job{padding:10px;background:var(--bg);border:1px solid var(--bd);border-radius:9px;margin:8px 0}.review-job-head{display:flex;align-items:center;gap:14px;flex-wrap:wrap}.review-job-head .title{margin-right:auto}.comments{margin:8px 0;padding-left:22px}.comments li{padding:5px 0}.comments time{display:block;font-size:11px}.comment-actions{display:flex;gap:6px;margin-top:4px}.comment-actions button,.comment-edit button{font-size:12px;padding:3px 8px}.comment-form{display:flex;gap:8px;margin-top:8px}.comment-form input{flex:1;min-width:160px}.comment-edit textarea{width:min(100%,640px);min-height:72px}.comment-edit>div{display:flex;gap:6px;margin-top:5px}
.manual-job-panel{margin:14px 0;padding:12px 14px;background:var(--card);border:1px solid var(--bd);border-radius:12px}.manual-job-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin-top:10px}.manual-job-form label{display:flex;flex-direction:column;gap:4px;color:var(--mut);font-size:11px;text-transform:uppercase;letter-spacing:.04em}.manual-job-form .wide{grid-column:1/-1}.manual-job-form textarea{resize:vertical}.manual-job-actions{display:flex;align-items:end}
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
.dash{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin:16px 0 8px}
.tile{background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:12px 14px}.tile b{display:block;font-size:26px;line-height:1.1}.tile span{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--mut)}
.daily{background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:12px 14px;margin-bottom:8px}.daily h2{margin:0 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--mut)}
.bars{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:6px;align-items:end;height:90px}.bars>div{display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;font-size:11px;color:var(--mut)}.bars i{display:block;width:100%;background:var(--ac);border-radius:4px 4px 0 0;min-height:2px}.bars .zero i{background:var(--bd)}
.empty{padding:40px;text-align:center;color:var(--mut)}
.profile-overlay{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:20px;background:rgba(16,19,26,.62)}.profile-dialog{width:min(440px,100%);padding:22px;background:var(--card);border:1px solid var(--bd);border-radius:14px;box-shadow:0 18px 60px rgba(0,0,0,.3)}.profile-dialog h2{margin:0 0 6px}.profile-dialog p{color:var(--mut);margin:0 0 16px}.profile-dialog button{display:block;width:100%;margin:8px 0;text-align:left;padding:10px 12px}
.new-profile-form{border-top:1px solid var(--bd);margin-top:12px;padding-top:12px}.new-profile-form h3{margin:0 0 10px}.new-profile-form label{display:flex;flex-direction:column;gap:5px;margin:10px 0;color:var(--mut)}.new-profile-form input{width:100%}.new-profile-form input[type=file]{font-size:12px}
`;
