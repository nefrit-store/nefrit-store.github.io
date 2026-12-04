// Cloudflare Worker «Нефрит»: оплата ЮKassa + заказы в Telegram.
// Secrets: BOT_TOKEN, CHAT_ID, WEBHOOK_SECRET, YK_SECRET. Vars: ALLOWED_ORIGIN, BOT_NAME, YK_SHOP_ID. KV: ORDERS.
// ВАЖНО: цены ниже должны совпадать с config.js (сервер доверяет только этим ценам).
const PRICES={raiden:6000,citlali:16000,wise:15500,belle:15500,yae:5000,keqing:5000,ganyu:4500,yoimiya:9500,furina:5000,hutao:9500,mizuki:10500,tartaglia:8000};
const KB={inline_keyboard:[[{text:"В работе",callback_data:"work"}],[{text:"Передан в доставку",callback_data:"ship"}],[{text:"Код ПВЗ отправлен",callback_data:"code"}]]};
const ST={paid:"✅ Оплачен",ship:"📮 Передан в доставку",work:"🛠 В работе",code:"🔑 Код ПВЗ отправлен"};
const tg=async(env,m,b)=>{for(let i=0;i<2;i++){try{const r=await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${m}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b),signal:AbortSignal.timeout(7000)});if(r.ok||(r.status<500&&r.status!==429))return r}catch{}}return{ok:false}};
const yk=(env,method,path,body,key)=>fetch("https://api.yookassa.ru/v3"+path,{method,headers:{"Authorization":"Basic "+btoa(env.YK_SHOP_ID+":"+env.YK_SECRET),"Content-Type":"application/json",...(key?{"Idempotence-Key":key}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(9000)});
const kvj=async(env,k)=>{try{return JSON.parse(await env.ORDERS.get(k))}catch{return null}};
const put=(env,k,v)=>env.ORDERS.put(k,typeof v==="string"?v:JSON.stringify(v),{expirationTtl:5184000});
const rnd=()=>Array.from(crypto.getRandomValues(new Uint8Array(10)),x=>"abcdefghjkmnpqrstuvwxyz23456789"[x%31]).join("");
const say=(env,chat,text)=>tg(env,"sendMessage",{chat_id:chat,text});
const tell=async(env,id,text)=>{if(!env.ORDERS)return false;const o=await kvj(env,"o:"+id);if(!o||!o.chat)return false;return !!(await say(env,o.chat,text)).ok};
const toOwner=(env,o,status)=>tg(env,"sendMessage",{chat_id:env.CHAT_ID,text:`${o.text}\nСтатус: ${status}`,reply_markup:KB});
async function onPaid(env,pid){
const r=await yk(env,"GET","/payments/"+encodeURIComponent(pid));if(!r.ok)return;
const p=await r.json(),num=p.metadata&&String(p.metadata.order||"").replace(/[^0-9]/g,"");
if(p.status!=="succeeded"||!p.paid||!num)return;
const o=await kvj(env,"o:"+num);if(!o||o.paid||Number(p.amount.value)!==Number(o.total))return;
o.paid=true;await put(env,"o:"+num,o);
await toOwner(env,o,ST.paid+" (ЮKassa)");
await tell(env,num,`Оплата заказа #${num} получена ✅\nЗаказ передан в работу.`);
}
async function onMessage(env,m){
const chat=String(m.chat.id),txt=m.text.trim();
const sm=txt.match(/^\/start(?:@\w+)?\s+([A-Za-z0-9]{6,40})$/);
if(sm){
if(!env.ORDERS)return say(env,chat,"Сервис временно недоступен. Попробуйте позднее, сайт перегружен.");
const id=await env.ORDERS.get("t:"+sm[1]),o=id&&await kvj(env,"o:"+id);
if(o&&(!o.chat||o.chat===chat)){
o.chat=chat;await put(env,"o:"+id,o);
await say(env,chat,`Заказ #${id} ${o.paid?"оплачен":"оформлен"} ✅\nВ этом чате мы будем присылать статус заказа, трек-номер и код получения.`);
await say(env,env.CHAT_ID,`Клиент подключил уведомления по заказу #${id}`);
}else await say(env,chat,"Эта ссылка уже использована или устарела. Попробуйте позднее, сайт перегружен.");
return;
}
if(chat===String(env.CHAT_ID)){
const rt=m.reply_to_message&&m.reply_to_message.text,idm=rt&&rt.match(/#([A-Za-z0-9]+)/),cm=txt.match(/^(трек|код)\s+(\S.{1,58})$/i);
if(!cm)return;
if(!idm){await say(env,env.CHAT_ID,"Чтобы отправить клиенту, ответьте (свайп влево) именно на сообщение заказа: «трек 123456» или «код 4821».");return}
const id=idm[1],val=cm[2].trim(),o=env.ORDERS?await kvj(env,"o:"+id):null;
const text=cm[1].toLowerCase()==="трек"?`Трек-номер заказа #${id}: ${val}\nВ первые дни данные на сайте перевозчика могут не появляться.`:`Заказ #${id} прибыл в пункт выдачи${o&&o.delivery?` (${o.delivery}${o.point?`, ${o.point}`:""})`:""} 🔑\nКод получения: ${val}`;
const ok=await tell(env,id,text);
await say(env,env.CHAT_ID,ok?`Отправлено клиенту: ${o&&o.who?o.who+", ":""}заказ #${id} ✅`:`Клиент ещё не подключил бота. Напишите ему вручную${o&&o.tg?`: ${o.tg}`:""}.`);
return;
}
if(txt==="/start"||txt.startsWith("/start@"))await say(env,chat,"Это бот заказов «Нефрит». Чтобы получать статус заказа, откройте ссылку на странице после оплаты.");
}
async function onCallback(env,q){
await tg(env,"answerCallbackQuery",{callback_query_id:q.id});
if(q.data==="paid")return;
if(!(q.message&&String(q.message.chat.id)===String(env.CHAT_ID)&&ST[q.data]))return;
const old=q.message.text||"";
if(old.includes("Статус: "+ST[q.data]))return;
const base=old.split("\n").filter(l=>!l.startsWith("Статус:")).join("\n").trimEnd();
const t=new Date().toLocaleString("ru-RU",{timeZone:"Europe/Moscow",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
await tg(env,"editMessageText",{chat_id:q.message.chat.id,message_id:q.message.message_id,text:`${base}\nСтатус: ${ST[q.data]} (${t})`,reply_markup:KB});
const idm=old.match(/#([A-Za-z0-9]+)/);if(!idm)return;
if(q.data==="ship")await tell(env,idm[1],`Заказ #${idm[1]} передан в доставку 📮\nТрек-номер пришлём отдельным сообщением.`);
if(q.data==="work")await tell(env,idm[1],`Заказ #${idm[1]} в работе 🛠\nКогда посылку отправим, пришлём трек-номер.`);
}
let BN="";const botName=async env=>{if(BN)return BN;try{const r=await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/getMe`,{signal:AbortSignal.timeout(3000)});const j=await r.json();BN=(j.result&&j.result.username)||""}catch{}return BN};
export default{
async fetch(req,env,ctx){
const u=new URL(req.url);
if(u.pathname==="/tg"){
if(req.method!=="POST"||req.headers.get("X-Telegram-Bot-Api-Secret-Token")!==env.WEBHOOK_SECRET)return new Response("no",{status:403});
const up=await req.json().catch(()=>null);
if(up)ctx.waitUntil((async()=>{try{if(up.callback_query)await onCallback(env,up.callback_query);if(up.message&&up.message.text)await onMessage(env,up.message)}catch(e){try{await say(env,env.CHAT_ID,"Ошибка бота: "+String(e&&e.message||e).slice(0,200))}catch{}}})());
return new Response("ok");
}
if(u.pathname==="/yk"){
if(req.method!=="POST")return new Response("no",{status:405});
const n=await req.json().catch(()=>null),pid=n&&n.object&&n.object.id;
if(n&&n.event==="payment.succeeded"&&pid&&env.YK_SECRET&&env.ORDERS)ctx.waitUntil(onPaid(env,String(pid)).catch(()=>{}));
return new Response("ok");
}
if(u.pathname==="/setup"){ // одноразовая настройка и проверка вебхука Telegram: /setup?key=<WEBHOOK_SECRET>
if(!env.WEBHOOK_SECRET||u.searchParams.get("key")!==env.WEBHOOK_SECRET)return new Response("no",{status:403});
let set=null,info=null;
try{const r=await tg(env,"setWebhook",{url:u.origin+"/tg",secret_token:env.WEBHOOK_SECRET,allowed_updates:["message","callback_query"]});set=r.json?await r.json():r}catch(e){set={error:String(e)}}
try{info=(await(await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/getWebhookInfo`,{signal:AbortSignal.timeout(7000)})).json()).result}catch(e){info={error:String(e)}}
return new Response(JSON.stringify({setWebhook:set,webhook:info,settings:{kv:!!env.ORDERS,bot_name:!!env.BOT_NAME,yookassa:!!env.YK_SECRET,chat_id:!!env.CHAT_ID}},null,1),{headers:{"Content-Type":"application/json; charset=utf-8"}});
}
if(req.method==="GET")return new Response("Nefrit API OK");
const ao=(env.ALLOWED_ORIGIN||"").trim().replace(/\/+$/,"").toLowerCase();
const cors={"Access-Control-Allow-Origin":ao,"Access-Control-Allow-Headers":"Content-Type","Access-Control-Allow-Methods":"POST, OPTIONS"},J={...cors,"Content-Type":"application/json"};
if(req.method==="OPTIONS")return new Response(null,{headers:cors});
if(req.method!=="POST"||!ao||(req.headers.get("Origin")||"").toLowerCase()!==ao)return new Response("no",{status:403,headers:cors});
let o;try{o=await req.json()}catch{return new Response("bad",{status:400,headers:cors})}
const bad=()=>new Response("bad",{status:400,headers:cors}),s=v=>String(v||"").slice(0,200),items=[];
for(const i of(Array.isArray(o.items)?o.items:[]).slice(0,20)){const p=PRICES[i&&i.id],q=Math.floor(Number(i&&i.q));if(!p||!(q>0&&q<=10))return bad();items.push({name:s(i.name)||i.id,q,price:p})}
if(!items.length||!o.name||!o.fam||!o.tg)return bad();
const sum=items.reduce((a,i)=>a+i.price*i.q,0),promo=o.promo==="NEFRIT10",total=promo?Math.round(sum*0.9):sum;
if(sum>100000)return new Response(JSON.stringify({ok:false,error:"limit"}),{status:400,headers:J});
if(!env.ORDERS)return new Response(JSON.stringify({ok:false}),{status:503,headers:J});
const num=String((parseInt(await env.ORDERS.get("n"))||1000)+1),id="#"+num,tok=rnd(),bn=(env.BOT_NAME||await botName(env)||"").replace("@",""),link=bn?`https://t.me/${bn}?start=${tok}`:"";
const text=`Новый заказ ${id}\n${items.map(i=>`• ${i.name} × ${i.q} = ${i.price*i.q} ₽`).join("\n")}\n${promo?"Промокод NEFRIT10 (−10%)\n":""}Итого: ${total} ₽\n\nПолучатель: ${s(o.fam)} ${s(o.name)}\nСвязь: ${s(o.tg)}\nДоставка: ${s(o.delivery)}\nГород: ${s(o.city)}\nАдрес пункта: ${s(o.point)}\n\nОтветьте на это сообщение словами «трек …» или «код …», бот перешлёт их клиенту.`;
const rec={who:(s(o.fam)+" "+s(o.name)).trim(),chat:null,delivery:s(o.delivery),point:s(o.point),tg:s(o.tg),text,total,paid:false};
await Promise.all([env.ORDERS.put("n",num),put(env,"o:"+num,rec),put(env,"t:"+tok,num)]);
if(!env.YK_SECRET){ // оплата не подключена: заказ сразу уходит в Telegram
const r=await toOwner(env,rec,"🆕 Новый заказ");
if(!r.ok)return new Response(JSON.stringify({ok:false}),{status:502,headers:J});
return new Response(JSON.stringify({ok:true,id,total,link}),{status:200,headers:J});
}
const ret=`${ao}/thanks.html?o=${num}`+(link?`&l=${encodeURIComponent(link)}`:"");
let url="";
try{const r=await yk(env,"POST","/payments",{amount:{value:total.toFixed(2),currency:"RUB"},capture:true,confirmation:{type:"redirect",return_url:ret},description:`Заказ #${num}, Нефрит`,metadata:{order:num}},crypto.randomUUID());
const j=await r.json();url=r.ok&&j.confirmation&&j.confirmation.confirmation_url||""}catch{}
if(!url)return new Response(JSON.stringify({ok:false}),{status:502,headers:J});
return new Response(JSON.stringify({ok:true,id,total,pay:url}),{status:200,headers:J});
}};
