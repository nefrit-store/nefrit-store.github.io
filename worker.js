// Cloudflare Worker «Нефрит»: заказ с сайта -> Telegram, номер заказа, кнопки статусов.
// Secrets: BOT_TOKEN, CHAT_ID, WEBHOOK_SECRET. Variable: ALLOWED_ORIGIN = https://ваш-ник.github.io (без слэша и без /figure_shop)
// KV binding ORDERS (по желанию) даёт номера #1001, #1002... Без него номер строится из времени.
const KB={inline_keyboard:[[{text:"Оплачен",callback_data:"paid"}],[{text:"Выкуплен у поставщика",callback_data:"bought"}],[{text:"Код ПВЗ отправлен",callback_data:"code"}]]};
const ST={paid:"✅ Оплачен",bought:"📦 Выкуплен у поставщика",code:"🔑 Код ПВЗ отправлен"};
const tg=(env,m,b)=>fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${m}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b)});
export default{
async fetch(req,env){
const u=new URL(req.url);
if(u.pathname==="/tg"){
if(req.method!=="POST"||req.headers.get("X-Telegram-Bot-Api-Secret-Token")!==env.WEBHOOK_SECRET)return new Response("no",{status:403});
const up=await req.json().catch(()=>null),q=up&&up.callback_query;
if(q&&q.message&&String(q.message.chat.id)===String(env.CHAT_ID)&&ST[q.data]){
const base=(q.message.text||"").split("\n").filter(l=>!l.startsWith("Статус:")).join("\n").trimEnd();
const t=new Date().toLocaleString("ru-RU",{timeZone:"Europe/Moscow",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
await tg(env,"editMessageText",{chat_id:q.message.chat.id,message_id:q.message.message_id,text:`${base}\nСтатус: ${ST[q.data]} (${t})`,reply_markup:KB});
}
if(q)await tg(env,"answerCallbackQuery",{callback_query_id:q.id});
return new Response("ok");
}
if(req.method==="GET")return new Response("Nefrit API OK");
const ao=(env.ALLOWED_ORIGIN||"").trim().replace(/\/+$/,"").toLowerCase();
const cors={"Access-Control-Allow-Origin":ao,"Access-Control-Allow-Headers":"Content-Type","Access-Control-Allow-Methods":"POST, OPTIONS"};
if(req.method==="OPTIONS")return new Response(null,{headers:cors});
if(req.method!=="POST"||!ao||(req.headers.get("Origin")||"").toLowerCase()!==ao)return new Response("no",{status:403,headers:cors});
let o;try{o=await req.json()}catch{return new Response("bad",{status:400,headers:cors})}
const s=v=>String(v||"").slice(0,200),items=(Array.isArray(o.items)?o.items:[]).slice(0,20);
if(!items.length||!o.name||!o.fam||!o.tg)return new Response("bad",{status:400,headers:cors});
const sum=items.reduce((a,i)=>a+Number(i.price)*Number(i.q),0),promo=o.promo==="NEFRIT10",total=promo?Math.round(sum*0.9):sum;
let id;
if(env.ORDERS){const c=parseInt(await env.ORDERS.get("n"))||1000;await env.ORDERS.put("n",String(c+1));id="#"+(c+1)}
else id="#"+Math.floor(Date.now()/1000).toString(36).toUpperCase();
const text=`Новый заказ ${id}\n${items.map(i=>`• ${s(i.name)} × ${Number(i.q)} = ${Number(i.price)*Number(i.q)} ₽`).join("\n")}\n${promo?"Промокод NEFRIT10 (−10%)\n":""}Итого: ${total} ₽\n\nПолучатель: ${s(o.fam)} ${s(o.name)}\nСвязь: ${s(o.tg)}\nДоставка: ${s(o.delivery)}\nГород: ${s(o.city)}\nАдрес пункта: ${s(o.point)}\n\nСтатус: 🆕 Новый заказ`;
const r=await tg(env,"sendMessage",{chat_id:env.CHAT_ID,text,reply_markup:KB});
if(!r.ok)return new Response(JSON.stringify({ok:false}),{status:502,headers:{...cors,"Content-Type":"application/json"}});
return new Response(JSON.stringify({ok:true,id,orderId:id,total}),{status:200,headers:{...cors,"Content-Type":"application/json"}});
}};
