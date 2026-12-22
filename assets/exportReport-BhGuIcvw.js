import{G as p,S as n,T as d,U as s}from"./index-Dm6zTgJr.js";function f(t){return new Promise((e,r)=>{const o=new FileReader;o.onload=()=>e(o.result),o.onerror=()=>r(new Error("تعذر تحويل التقرير إلى ملف.")),o.readAsDataURL(new Blob([t],{type:"text/html;charset=utf-8"}))})}function l(t,e){const r=new Blob([e],{type:"text/html;charset=utf-8"}),o=URL.createObjectURL(r),a=document.createElement("a");a.href=o,a.download=t,document.body.appendChild(a),a.click(),a.remove(),setTimeout(()=>URL.revokeObjectURL(o),4e3)}async function m(t,e){if(p.isNativePlatform()){const r=await f(e);await n.writeFile({path:t,data:r,directory:d.Cache});const o=await n.getUri({path:t,directory:d.Cache});try{await s.share({title:t,url:o.uri,dialogTitle:"تصدير التقرير"})}catch{l(t,e)}return}l(t,e)}const i=t=>String(t??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");function g({title:t,subtitle:e,blocks:r}){return`<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${i(t)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; color: #0b1c30; background: #f8f9ff; }
  h1 { margin: 0 0 4px; font-size: 22px; color: #005049; }
  .sub { color: #6d7a77; font-size: 13px; margin-bottom: 20px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; margin-bottom: 20px; }
  .kpi { background: #ffffff; border: 1px solid #dce9ff; border-radius: 10px; padding: 12px; }
  .kpi .lbl { font-size: 12px; color: #6d7a77; margin-bottom: 4px; }
  .kpi .val { font-size: 18px; font-weight: 700; color: #0b1c30; }
  table { width: 100%; border-collapse: collapse; background: #ffffff; border: 1px solid #dce9ff; border-radius: 10px; overflow: hidden; margin-bottom: 20px; }
  th { background: #e5eeff; color: #005049; text-align: right; padding: 10px; font-size: 12px; }
  td { padding: 10px; border-top: 1px solid #eff4ff; font-size: 13px; }
  tr:nth-child(even) td { background: #f8fbff; }
  .sec { font-size: 15px; font-weight: 700; margin: 18px 0 8px; color: #004b73; }
  footer { margin-top: 24px; font-size: 11px; color: #8f9098; text-align: center; }
</style>
</head>
<body>
<h1>${i(t)}</h1>
<div class="sub">${i(e)}</div>
${r.join(`
`)}
<footer>تم توليد هذا التقرير محلياً من بيانات الصيدلية على هذا الجهاز.</footer>
</body>
</html>`}function x(t,e){return`<div class="kpi"><div class="lbl">${i(t)}</div><div class="val">${i(e)}</div></div>`}function h(t,e){const r=`<tr>${t.map(a=>`<th>${i(a)}</th>`).join("")}</tr>`,o=e.map(a=>`<tr>${a.map(c=>`<td>${i(c??"—")}</td>`).join("")}</tr>`).join("");return`<table>${r}${o}</table>`}export{g as b,m as e,x as k,h as t};
