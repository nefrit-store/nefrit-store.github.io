// Cloudflare Worker «Нефрит»: заказ -> Telegram, номер заказа, кнопки статусов и сообщения клиенту через бота.
// Secrets: BOT_TOKEN, CHAT_ID, WEBHOOK_SECRET. Variable: ALLOWED_ORIGIN = https://nefrit-store.github.io
// KV binding ORDERS нужен для номеров #1001... и для сообщений клиентам (без него эти функции выключены).
const KB={inline_keyboard:[[{text:"Оплачен",callback_data:"paid"}],[{text:"Выкуплен у поставщика",callback_data:"bought"}],[{text:"Код ПВЗ отправлен",callback_data:"code"}]]};
const ST={paid:"✅ Оплачен",bought:"📦 Выкуплен у поставщика",code:"🔑 Код ПВЗ отправлен"};
const tg=(env,m,b)=>fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${m}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b)});
const kvj=async(env,k)=>{try{return JSON.parse(await env.ORDERS.get(k))}catch{return null}};
const put=(env,k,v)=>env.ORDERS.put(k,typeof v==="string"?v:JSON.stringify(v),{expirationTtl:5184000});
const rnd=()=>Array.from(crypto.getRandomValues(new Uint8Array(10)),x=>"abcdefghjkmnpqrstuvwxyz23456789"[x%31]).join("");
let BN="";
const botName=async env=>{if(BN)return BN;try{const r=await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/getMe`);const j=await r.json();BN=(j.result&&j.result.username)||""}catch{}return BN};
const tell=async(env,id,text)=>{if(!env.ORDERS)return false;const o=await kvj(env,"o:"+id);if(!o||!o.chat)return false;const r=await tg(env,"sendMessage",{chat_id:o.chat,text});return !!r.ok};
const owner=(env,text)=>tg(env,"sendMessage",{chat_id:env.CHAT_ID,text});
async function onMessage(env,m){
const chat=String(m.chat.id),txt=m.text.trim();
const sm=txt.match(/^\/start(?:@\w+)?\s+([A-Za-z0-9]{6,40})$/);
if(sm){
if(!env.ORDERS)return;
const id=await env.ORDERS.get("t:"+sm[1]),o=id&&await kvj(env,"o:"+id);
if(o&&!o.chat){
o.chat=chat;await put(env,"o:"+id,o);
await tg(env,"sendMessage",{chat_id:chat,text:`Заказ #${id} оформлен ✅\nМенеджер свяжется с вами здесь для подтверждения и оплаты. В этом чате мы будем присылать статус заказа, трек-номер и код получения в пункте выдачи.`});
await owner(env,`Клиент подключил уведомления по заказу #${id}`);
}else await tg(env,"sendMessage",{chat_id:chat,text:"Эта ссылка уже использована или устарела. Напишите нам в поддержку."});
return;
}
if(chat===String(env.CHAT_ID)){
const rt=m.reply_to_message&&m.reply_to_message.text,idm=rt&&rt.match(/#([A-Za-z0-9]+)/),cm=txt.match(/^(трек|код)\s+(\S.{1,58})$/i);
if(!idm||!cm)return;
const id=idm[1],val=cm[2].trim(),o=env.ORDERS?await kvj(env,"o:"+id):null;
const text=cm[1].toLowerCase()==="трек"?`Трек-номер заказа #${id}: ${val}\nОтслеживать посылку можно на сайте перевозчика; в первые дни данные могут не появляться.`:`Заказ #${id} прибыл в пункт выдачи${o&&o.delivery?` (${o.delivery}${o.point?`, ${o.point}`:""})`:""} 🔑\nКод получения: ${val}\nЗабрать посылку нужно в течение срока хранения.`;
const ok=await tell(env,id,text);
await owner(env,ok?`Отправлено клиенту (заказ #${id}) ✅`:`Клиент ещё не подключил бота. Напишите ему вручную${o&&o.tg?`: ${o.tg}`:""}.`);
return;
}
if(txt==="/start"||txt.startsWith("/start@"))await tg(env,"sendMessage",{chat_id:chat,text:"Это бот заказов «Нефрит». Чтобы получать статус заказа, откройте ссылку из окна подтверждения на сайте."});
}
export default{
async fetch(req,env){
const u=new URL(req.url);
if(u.pathname==="/tg"){
if(req.method!=="POST"||req.headers.get("X-Telegram-Bot-Api-Secret-Token")!==env.WEBHOOK_SECRET)return new Response("no",{status:403});
const up=await req.json().catch(()=>null),q=up&&up.callback_query,m=up&&up.message;
if(q){
if(q.message&&String(q.message.chat.id)===String(env.CHAT_ID)&&ST[q.data]){
const old=q.message.text||"";
if(!old.includes("Статус: "+ST[q.data])){
const base=old.split("\n").filter(l=>!l.startsWith("Статус:")).join("\n").trimEnd();
const t=new Date().toLocaleString("ru-RU",{timeZone:"Europe/Moscow",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
await tg(env,"editMessageText",{chat_id:q.message.chat.id,message_id:q.message.message_id,text:`${base}\nСтатус: ${ST[q.data]} (${t})`,reply_markup:KB});
const idm=old.match(/#([A-Za-z0-9]+)/);
if(idm&&q.data==="paid")await tell(env,idm[1],`Оплата заказа #${idm[1]} получена ✅\nЗаказ в обработке: оформляем выкуп у зарубежного поставщика.`);
if(idm&&q.data==="bought")await tell(env,idm[1],`Заказ #${idm[1]} выкуплен у зарубежного поставщика 📦\nКогда посылку отправят, пришлём трек-номер.`);
}
}
await tg(env,"answerCallbackQuery",{callback_query_id:q.id});
}
if(m&&m.text)await onMessage(env,m);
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
if(!(sum>0))return new Response("bad",{status:400,headers:cors});
if(sum>100000)return new Response(JSON.stringify({ok:false,error:"limit"}),{status:400,headers:{...cors,"Content-Type":"application/json"}});
let id,num="";
if(env.ORDERS){const c=parseInt(await env.ORDERS.get("n"))||1000;num=String(c+1);await env.ORDERS.put("n",num);id="#"+num}
else id="#"+Math.floor(Date.now()/1000).toString(36).toUpperCase();
const text=`Новый заказ ${id}\n${items.map(i=>`• ${s(i.name)} × ${Number(i.q)} = ${Number(i.price)*Number(i.q)} ₽`).join("\n")}\n${promo?"Промокод NEFRIT10 (−10%)\n":""}Итого: ${total} ₽\n\nПолучатель: ${s(o.fam)} ${s(o.name)}\nСвязь: ${s(o.tg)}\nДоставка: ${s(o.delivery)}\nГород: ${s(o.city)}\nАдрес пункта: ${s(o.point)}\n\nОтветьте на это сообщение словами «трек …» или «код …», бот перешлёт их клиенту.\nСтатус: 🆕 Новый заказ`;
const r=await tg(env,"sendMessage",{chat_id:env.CHAT_ID,text,reply_markup:KB});
if(!r.ok)return new Response(JSON.stringify({ok:false}),{status:502,headers:{...cors,"Content-Type":"application/json"}});
let link="";
if(env.ORDERS){const tok=rnd();await put(env,"o:"+num,{chat:null,delivery:s(o.delivery),point:s(o.point),tg:s(o.tg)});await put(env,"t:"+tok,num);const bn=await botName(env);if(bn)link=`https://t.me/${bn}?start=${tok}`}
return new Response(JSON.stringify({ok:true,id,orderId:id,total,link}),{status:200,headers:{...cors,"Content-Type":"application/json"}});
}};
