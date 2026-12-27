/**
 * FAR OUT • dependency-free generator, Node 22+
 * node scripts/generate-questions.mjs            prepare current / next UTC pack
 * node scripts/generate-questions.mjs --check    validate only, with no network
 * Facts & aliases: Wikidata (CC0). No keys or user information are sent.
 */
import {readFileSync} from 'node:fs';
import {readFile,writeFile,rename,unlink,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';

const dir=fileURLToPath(new URL('../data/',import.meta.url));
// ─── CAPITAL FLIGHTS · verified Wikidata coordinates in fallback.json ──
// Spherical great-circle distance, rounded once to the nearest kilometre.
// These functions are shared verbatim by the game and daily generator.
function flightDistance(a,b){
 const rad=Math.PI/180;
 const h=Math.sin((b.lat-a.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;
 return Math.round(12742.0176*Math.asin(Math.min(1,Math.sqrt(h))))
}
function flightAtlas(questions){
 const rows=questions.find(q=>q.id==='capitals')?.answers||[];
 if(rows.length<200||!rows.every(a=>/^Q[1-9]\d*$/.test(a.qid)&&Number.isFinite(a.lat)&&Math.abs(a.lat)<=90&&Number.isFinite(a.lon)&&Math.abs(a.lon)<=180&&Number.isInteger(a.langs)&&a.langs>0&&/^https:\/\/en\.wikipedia\.org\/wiki\//.test(a.wiki)))return null;
 const cities=rows.slice().sort((a,b)=>b.langs-a.langs||+a.qid.slice(1)-Number(b.qid.slice(1)));
 const ids=new Map(cities.map(a=>[a.qid,a]));
 if(ids.size!==cities.length)return null;
 const cache=new Map();
 function distances(from){
  if(!cache.has(from))cache.set(from,new Map(cities.map(to=>[to,flightDistance(from,to)])));
  return cache.get(from)
 }
 return {cities,ids,distances}
}
function flightQuestion(atlas,id){
 if(!atlas||typeof id!=='string')return null;
 const [template,key,b,c,...extra]=id.split('-'),first=atlas.ids.get(key);
 if(!first||extra.length)return null;
 const near=atlas.distances(first),answers=[];
 let prompt;
 if(template==='range'){
  const lo=Number(b),hi=Number(c);
  if(String(lo)!==b||String(hi)!==c||lo<25||hi>20025||!(lo<hi)||lo%25||hi%25)return null;
  prompt='Name a capital '+lo.toLocaleString('en-US')+' to '+hi.toLocaleString('en-US')+' km from '+first.name+'.';
  for(const place of atlas.cities){
   const distance=near.get(place);
   if(distance>=lo&&distance<=hi)answers.push({place,detail:distance.toLocaleString('en-US')+' km from '+first.name})
  }
 }else if(template==='compass'){
  const other=atlas.ids.get(b),line=atlas.ids.get(c);
  if(!other||!line||new Set([key,b,c]).size!==3||line.lat===first.lat)return null;
  // The nearer reference lies on the opposite side of the latitude line,
  // so none of the names in the clue can be a correct answer.
  const north=first.lat<line.lat,far=atlas.distances(other),side=north?'north':'south';
  prompt='Name a capital '+side+' of '+line.name+' and closer to '+first.name+' than to '+other.name+'.';
  if(prompt.length>88)return null;
  for(const place of atlas.cities){
   if(!(north?place.lat>line.lat:place.lat<line.lat)||near.get(place)>=far.get(place))continue;
   answers.push({place,detail:side+' of '+line.name+' · '+near.get(place).toLocaleString('en-US')+' km to '+first.name+' vs '+far.get(place).toLocaleString('en-US')+' km to '+other.name})
  }
 }else return null;
 if(answers.length<20)return null;
 return {id,template,prompt,answers:answers.map(({place,detail},i)=>({
  name:place.name,aliases:place.aliases,wiki:place.wiki,langs:place.langs,
  detail,tier:Math.floor(i*5/answers.length)
 }))}
}
function drawFlight(atlas,recent=[],rng=Math.random){
 if(!atlas)return null;
 const cities=atlas.cities,pick=()=>cities[Math.floor(rng()*(rng()<.65?60:cities.length))];
 for(let attempt=0;attempt<48;attempt++){
  const a=pick(),b=pick(),c=pick();
  if(new Set([a,b,c]).size!==3)continue;
  let id;
  if(rng()<.5){
   const d=atlas.distances(a),x=d.get(b),y=d.get(c),step=rng()<.55?250:25;
   const lo=Math.floor(Math.min(x,y)/step)*step,hi=Math.ceil(Math.max(x,y)/step)*step;
   id=['range',a.qid,lo,hi].join('-')
  }else id=['compass',a.qid,b.qid,c.qid].join('-');
  if(recent.includes(id))continue;
  const q=flightQuestion(atlas,id);if(q)return q
 }
 return null
}

const atlas=flightAtlas(JSON.parse(readFileSync(join(dir,'fallback.json'),'utf8')).questions);
assert(atlas,'Missing or invalid Wikidata capital coordinates.');
const API='https://query.wikidata.org/sparql';
const DAY=86400000, N=7, MIN=20, LOOKBACK=60, CAP=120, MAX_TRIES=32;
const agent='FarOutTrivia/1.0 (educational GitHub Pages game; daily public trivia data generator)';
const date=t=>new Date(t).toISOString().slice(0,10);
const clean=s=>s.toLowerCase().trim().normalize('NFD').replace(/\p{M}/gu,'').replace(/ł/g,'l').replace(/ø/g,'o').replace(/đ/g,'d').replace(/æ/g,'ae').replace(/ß/g,'ss').replace(/œ/g,'oe').replace(/&/g,' and ').replace(/[‐‑‒–—-]/g,' ').replace(/[^\p{L}\p{N}\s+#]/gu,'').trim().replace(/\s+/g,' ').replace(/^(the|an|a) /,'');
const safe=s=>typeof s==='string' && !!s.trim() && s.length<=90 && !/[<>{}|\p{Cc}\p{Cf}]/u.test(s) &&
  !/(?:^|[^a-z])(?:porn\w*|xxx|slut|whore|asshole|nsfw|erotic\w*|sex(?:ual\w*)?|hentai|fetish\w*|nude|nudity|rape|suicide|genocide|massacre|nazi\w*|hitler|terroris\w*|slur|racis\w*|slavery|fuck\w*|shit\w*|bitch\w*|cunt\w*|nigg\w*|fagg\w*|bastard\w*|casino\w*|gambling|stripper|pussy|cocaine|heroin)(?![a-z])/iu.test(s)
  && !/^(?:Q\d+|unknown|unnamed|untitled|none|disambiguation|list of\b.*|category:.*)$/i.test(s);
const country={30:'the United States',145:'the United Kingdom',142:'France',183:'Germany',38:'Italy',29:'Spain',16:'Canada',408:'Australia',17:'Japan',668:'India',155:'Brazil',148:'China',96:'Mexico',55:'the Netherlands',36:'Poland',39:'Switzerland',34:'Sweden',20:'Norway',35:'Denmark',31:'Belgium',40:'Austria',45:'Portugal',41:'Greece',43:'Turkey',28:'Hungary',213:'Czechia',884:'South Korea',252:'Indonesia',664:'New Zealand',258:'South Africa',414:'Argentina',33:'Finland',27:'Ireland',218:'Romania'};
const templates=[];
function add(key,options,wording,clause,group){
 const variants=Object.entries(options).map(([qid,name])=>({
  id:key+'-'+qid,template:key,prompt:'Name '+wording.replace('@',name)+'.',
  where:clause.replaceAll('@','wd:Q'+qid),group
 }));
 templates.push({key,group,variants});
}
// Fixed entities, predicates and English wording prevent open-ended category injection.
// Avoid expensive unbounded subclass paths. Each template defines its own relation.
const places=[
 ['city','a city or town','515 3957 1549591 5119 200250 1637706 174844 1093829 13218391 3301053 21010817 494721 1749269'],
 ['river','a river',4022],['lake','a lake',23397],['mountain','a mountain',8502],
 ['isle','an island',23442],['volcano','a volcano',8072],['airport','an airport',1248784],
 ['station','a railway station',55488],['college','a university',3918],['museum','a museum',33506],
 ['castle','a castle',23413],['bridge','a bridge',12280],['stadium','a stadium',483110],
 ['nationalpark','a national park','46169 34918903'],['park','a park',22698],['library','a library',7075],
 ['beach','a beach',40080],['glacier','a glacier',35666],['hospital','a hospital',16917]
];
for(const [key,label,kind] of places)
 add(key,country,label+' in @','VALUES ?class { '+String(kind).split(' ').map(x=>'wd:Q'+x).join(' ')+' } ?item wdt:P17 @; wdt:P31 ?class .','place');
const people=[
 ['actor','a film actor',10800557],['director','a film director',2526255],['singer','a singer',177220],
 ['writer','a writer',36180],['novelist','a novelist',6625963],['poet','a poet',49757],
 ['painter','a painter',1028181],['composer','a composer',36834],['musician','a musician',639669],
 ['songwriter','a songwriter',753110],['physicist','a physicist',169470],['mathematician','a mathematician',170790],
 ['astronaut','an astronaut',11631],['engineer','an engineer',81096],['presenter','a TV presenter',947873],
 ['journalist','a journalist',1930187],['football','a soccer player',937857],['tennis','a tennis player',10833314],
 ['basketball','a basketball player',3665646],['cyclist','a competitive cyclist',2309784],
 ['hockey','an ice hockey player',11774891],['racer','a racing driver',378622],
 ['baseball','a baseball player',10871364],['cricketer','a cricketer',12299841],['rower','a competitive rower',13382576]
];
for(const [key,label,job] of people)
 add(key,country,label+' with citizenship in @','?item wdt:P106 wd:Q'+job+'; wdt:P27 @; wdt:P31 wd:Q5 .','person');
const film='VALUES ?class { wd:Q11424 wd:Q24869 wd:Q202866 } ?item wdt:P31 ?class; ';
add('directed',{8877:'Steven Spielberg',43203:'Clint Eastwood',56094:'Francis Ford Coppola',44426:'Rainer Werner Fassbinder'},'a film directed by @',film+'wdt:P57 @ .','arts');
add('cast',{2263:'Tom Hanks',80405:'Julianne Moore',35332:'Brad Pitt',2685:'Arnold Schwarzenegger',160432:'Jude Law',43203:'Clint Eastwood',55294:'Kenneth Branagh'},'a film featuring @',film+'wdt:P161 @ .','arts');
add('book',{35064:'Agatha Christie',39829:'Stephen King',214642:'Paul Auster',7243:'Leo Tolstoy',34660:'J. K. Rowling',23434:'Ernest Hemingway'},'a literary work by @','VALUES ?class { wd:Q571 wd:Q8261 wd:Q7725634 } ?item wdt:P31 ?class; wdt:P50 @ . FILTER NOT EXISTS { ?item wdt:P136 wd:Q49084 }','arts');
add('painting',{5582:'Vincent van Gogh',296:'Claude Monet',5593:'Pablo Picasso',5598:'Rembrandt'},'a painting by @','?item wdt:P31 wd:Q3305213; wdt:P170 @ .','arts');
add('song',{1299:'the Beatles',26876:'Taylor Swift',392:'Bob Dylan',2808:'Elton John',303:'Elvis Presley',2831:'Michael Jackson',40912:'Frank Sinatra'},'a song performed by @','VALUES ?class { wd:Q7366 wd:Q134556 wd:Q105543609 } ?item wdt:P31 ?class; wdt:P175 @ .','arts');
add('prize',{37922:'Literature',38104:'Physics',44585:'Chemistry',80061:'Physiology or Medicine'},'a winner of the Nobel Prize in @','?item wdt:P166 @; wdt:P31 wd:Q5 .','award');
add('oscar',{103916:'Actor',106291:'Supporting Actor',106301:'Supporting Actress',103360:'Director'},'a person who won the Oscar for Best @','?item wdt:P166 @; wdt:P31 wd:Q5 .','award');
const pool=templates.flatMap(t=>t.variants);
const byId=new Map(pool.map(v=>[v.id,v]));
function plan(day,history) {
 const seen=new Set(Object.entries(history).filter(([d])=>Math.abs(Date.parse(day)-Date.parse(d))<=DAY*LOOKBACK).flatMap(([,ids])=>ids));
 let seed=Number(day.replaceAll('-',''))^0x1e537e;
 function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
 const queues={};
 for(const t of templates){
  const list=shuffle(t.variants.filter(x=>!seen.has(x.id)));
  if(list.length) (queues[t.group]??=[]).push(list);
 }
 Object.values(queues).forEach(shuffle);
 // Alternate between a broad place and a familiar occupation as the opener.
 const startKey=Math.floor(Date.parse(day)/DAY)%2?'city':['singer','actor','football','tennis'][Math.floor(random()*4)];
 for(const group of Object.values(queues)){
  group.sort((a,b)=>Number(b[0].template===startKey)-Number(a[0].template===startKey));
 }
 const candidates=[];
 // Round-robin across subject families and template variants, even after a rejection.
 const order=startKey==='city'?['place','arts','person','place','award','person','place','arts','person']:['person','arts','place','person','award','place','person','arts','place'];
 while(candidates.length<pool.length){
  const start=candidates.length;
  for(const group of order){
   const q=queues[group];if(!q?.length) continue;
   const list=q.shift();candidates.push(list.pop());if(list.length)q.push(list);
  }
  if(start===candidates.length)break;
 }
 // Give a new installation an approachable first pair of flights.
 const first=[
 ['city-30','directed-8877','football-155','book-35064','river-183','oscar-103916','song-1299','cast-35332','mountain-39'],
 ['city-17','cast-2263','tennis-30','song-26876','river-142','prize-37922','nationalpark-30','book-39829','singer-145']
 ][Object.keys(history).length];
 if(first) return [...first.map(id=>byId.get(id)).filter(v=>v&&!seen.has(v.id)),...candidates.filter(c=>!first.includes(c.id))];
 return candidates;
}

let last=0;
async function query(sparql){
 for(let attempt=0;attempt<3;attempt++){
  await sleep(Math.max(0,last+1100-Date.now()));last=Date.now();
  let wait=2500*2**attempt;
  try {
   const url=API+'?format=json&query='+encodeURIComponent(sparql);
   const res=await fetch(url,{headers:{'User-Agent':agent,Accept:'application/sparql-results+json'},signal:AbortSignal.timeout(32000)});
   if(!res.ok){
    const secs=Number(res.headers.get('retry-after'));
    if(secs>90)throw new Error('Stop for WDQS rate limit');
    if(secs>0)wait=Math.max(wait,secs*1000);
    throw new Error('WDQS HTTP '+res.status);
   }
   const rows=(await res.json()).results.bindings;
   assert(Array.isArray(rows),'Bad SPARQL response');
   return rows.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,v.value])));
  } catch(e){
   if(attempt===2||e.message.startsWith('Stop'))throw e;
   console.warn('Retrying after '+e.message);await sleep(wait);
  }
 }
}
const QID=/^http:\/\/www\.wikidata\.org\/entity\/Q[1-9]\d*$/;
function validWiki(s){return typeof s==='string' && /^https:\/\/en\.wikipedia\.org\/wiki\/[^\s<>"#]+$/.test(s)}
// Cross-check imported labels against English article titles. Handle common
// abbreviations only within their question and reject collisions before saving.
function refine(spec,entries) {
 const extras={
  'New York City':['NYC','New York','Big Apple'],'Los Angeles':['LA'],'San Francisco':['SF'],
  'Washington, D.C.':['Washington DC','DC','Washington'],'Las Vegas':['Vegas'],'Saint Paul':['St Paul'],
  'E.T. the Extra-Terrestrial':['ET','ET the Extraterrestrial'],'A.I. Artificial Intelligence':['AI','Artificial Intelligence'],
  'Raiders of the Lost Ark':['Indiana Jones and the Raiders of the Lost Ark'],
  'Leonardo DiCaprio':['Leo DiCaprio'],'Daniel Alves':['Dani Alves'],'Dani Alves':['Daniel Alves'],
  'Vinícius Júnior':['Vini Jr','Vinicius Jr'],'Neymar':['Neymar Jr'],'Alisson Becker':['Alisson'],
  'Marcelo Vieira':['Marcelo'],'Ederson':['Ederson Moraes'],'Antony dos Santos':['Antony'],
  'Ronaldo':['R9','Ronaldo Nazario'],'Roger Federer':['Federer']
 };
 const bad=new Set(['Manhattan','The Bronx','Queens','Staten Island','Brooklyn','Mackinac National Park','Chiricahua National Park',
 'National Park of the United States','Establishment of Grand Teton National Park','National Vigilance Park','North Cascades National Park Complex',
 'Neymar Mbappé','Patient Zero','I Knew It, I Knew You','Prohibition','Agatha Christie’s Secret Notebooks: Fifty Years of Mysteries in the Making',
 'Anne Carson','Jana Novotná','Carlos Alberto Parreira','Félix Candela','Giannina Braschi','Redfoo','Jim Kelly']);
 const seen=new Set(),parkNames=new Set();
 const answers=[];
 for(const entry of entries){
  let a={...entry,aliases:[...entry.aliases]};
  const title=decodeURIComponent(a.wiki.split('/wiki/')[1]).replaceAll('_',' ');
  const simple=title.replace(/ \([^()]*\)$/,'');
  if(!safe(title)||!safe(a.name)||/^(?:list of|establishment of|category:|history of|outline of) /i.test(title))continue;
  if(/miniseries|tv series/i.test(title)&&['directed','cast'].includes(spec.template))continue;
  if(spec.template==='book'&&/secret notebooks/i.test(a.name))continue;
  if(spec.group==='person'||spec.group==='award'){
   if(!clean(a.name).split(' ').some(w=>w.length>=2&&clean(simple).split(' ').includes(w)))a.name=simple;
  }
  if(bad.has(a.name)||bad.has(simple))continue;
  if(spec.template==='nationalpark'){
   if(spec.id==='nationalpark-30'&&!(/ National Park( and Preserve)?$/.test(a.name)||a.name==='National Park of American Samoa'))continue;
   const key=a.name.replace(/ National Park( and Preserve)?$/,'').replace(/^National Park of /,'');
   if(parkNames.has(key))continue;
   parkNames.add(key);a.aliases.push(key,key+' National Park')
  }
  if(spec.template==='city')a.aliases.push(a.name.replace(/-shi$|, [A-Z].*$/,''));
  if(spec.template==='river'){const core=a.name.replace(/ River$/,'');a.aliases.push(core,core+' River','River '+core)}
  if(spec.template==='oscar'||spec.template==='prize'){
   const surname=a.name.split(' ').at(-1);
   if(surname.length>3)a.aliases.push(surname)
  }
  a.aliases.push(simple,...(Object.hasOwn(extras,a.name)?extras[a.name]:[]));
  const key=clean(a.name);
  if(!key||!safe(a.name)||seen.has(key))continue;
  seen.add(key);answers.push(a);
 }
 const claims=new Map();
 for(const a of answers)for(const v of a.aliases){
  const k=clean(v);
  if(!claims.has(k))claims.set(k,a);else if(claims.get(k)!==a)claims.set(k,null);
 }
 for(const a of answers){
  a.aliases=a.aliases.filter(v=>{
   const k=clean(v);
   if(!k||!safe(v)||seen.has(k)||claims.get(k)!==a||/^(?:mr green|pink city|double dubuque|capital of the world|center of the universe|serena slam|chi raq|the five boroughs|five boroughs)$/i.test(k))return false;
   seen.add(k);return true
  });
 }
 answers.forEach((a,i)=>a.tier=Math.floor(i*5/answers.length));
 return answers;
}
async function collect(spec) {
 // Sitelinks only shortlists candidates. Only distinct Wikipedia pages count for tiers.
 const rows=await query('SELECT DISTINCT ?item ?name ?english ?pop WHERE { '+spec.where+
   ' ?item wikibase:sitelinks ?pop . ?a schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?english . FILTER(LANG(?english)="en") OPTIONAL { ?item rdfs:label ?name . FILTER(LANG(?name)="en") } } ORDER BY DESC(?pop) ?item LIMIT '+CAP);
 if(rows.length<MIN)return null;
 const names=new Map();
 for(const {item,name:label,english} of rows){
  if(!english)continue;
  
  const name=label||english.replace(/ \([^)]*\)$/,'');
  if(!QID.test(item)||!safe(name)||!clean(name))continue;
  names.set(item,name.trim());
 }
 if(names.size<MIN)return null;
 const ids=[...names.keys()].map(x=>'wd:'+x.split('/').pop()).join(' ');
 const facts=await query('SELECT ?item ?article (COUNT(DISTINCT ?page) AS ?langs) WHERE { VALUES ?item { '+ids+
  ' } ?article schema:about ?item; schema:isPartOf <https://en.wikipedia.org/> . ?page schema:about ?item . FILTER(CONTAINS(STR(?page),".wikipedia.org/wiki/")) } GROUP BY ?item ?article LIMIT '+CAP);
 if(facts.length<MIN)return null;
 const alts=await query('SELECT ?item ?alias WHERE { VALUES ?item { '+ids+' } ?item skos:altLabel ?alias . FILTER(LANG(?alias)="en") } ORDER BY ?item ?alias LIMIT 2500');
 const byItem=new Map();
 for(const {item,article,langs} of facts){
  if(!names.has(item)||!validWiki(article)||!Number.isSafeInteger(+langs)||+langs<1)continue;
  const slug=decodeURIComponent(article.split('/wiki/')[1]).replaceAll('_',' ');
  if(!safe(slug)||/disambiguation|^list of /i.test(slug))continue;
  if(spec.group==='person'||spec.group==='award'){
   if(!/^[\p{L}]/u.test(names.get(item)))continue;
  }
  byItem.set(item,{name:names.get(item),aliases:[],langs:+langs,wiki:article});
 }
 if(byItem.size<MIN)return null;
 // Ambiguous labels are not guesses. Drop all homonyms; only import unambiguous aliases.
 const counts=new Map(), claim=(s,id)=>{const k=clean(s);if(!counts.has(k))counts.set(k,id);else if(counts.get(k)!==id)counts.set(k,null)};
 for(const [id,a] of byItem)claim(a.name,id);
 for(const [id,a] of byItem)if(!counts.get(clean(a.name)))byItem.delete(id);
 const reserved=new Set(counts.keys());
 alts.sort((a,b)=>a.alias.length-b.alias.length);
 const imports=alts.filter(({item,alias})=>byItem.has(item)&&safe(alias)&&clean(alias).length>=2&&
   !reserved.has(clean(alias)) && !/^(?:[a-z]{1,2}|[0-9]+|https?:.*)$/i.test(alias.trim()));
 for(const {item,alias} of imports)claim(alias,item);
 for(const {item,alias} of imports){
  const a=byItem.get(item),k=clean(alias);
  if(counts.get(k)===item && !a.aliases.some(t=>clean(t)===k) && a.aliases.length<18) a.aliases.push(alias.trim());
 }
 const answers=refine(spec,[...byItem.values()].sort((a,b)=>b.langs-a.langs || (a.wiki<b.wiki?-1:1)));
 if(answers.length<MIN)return null;
 answers.forEach((a,i)=>a.tier=Math.floor(i*5/answers.length));
 return {id:spec.id,template:spec.template,prompt:spec.prompt,answers};
}
async function generate(day,history) {
 const pack=[],used=new Set();let attempts=0,errors=0;
 const candidates=plan(day,history);
 // Every third UTC date adds one computed geography clue to six live WDQS prompts.
 // As with live prompts, prepare one immutable answer list for all players.
 let flight=null;
 if(Object.keys(history).length>=2 && Math.floor(Date.parse(day)/DAY)%3===0){
  let seed=Number(day.replaceAll('-',''));
  const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
  const omit=Object.entries(history).filter(([d])=>Math.abs(Date.parse(day)-Date.parse(d))<=DAY*LOOKBACK).flatMap(([,keys])=>keys);
  flight=drawFlight(atlas,omit,rng);
  if(flight)validateQuestion(flight);
 }
 for(const spec of candidates){
  if(used.has(spec.template))continue;
  if(++attempts>MAX_TRIES)break;
  try{
   console.log('Checking',spec.id,spec.prompt);
   const q=await collect(spec);if(!q){console.log('Insufficient clear entries');continue}
   validateQuestion(q); used.add(spec.template);pack.push(q);
   console.log('Accepted',q.answers.length);
   if(pack.length===N-1&&flight)pack.splice(3,0,flight);
   if(pack.length===N)return pack;
  }catch(e){
   console.warn('Rejected',spec.id,e.message);
   if(e.message.startsWith('Stop')||++errors>=5)throw e;
  }
 }
 throw Error('Fewer than seven verified questions. Keeping the previous release.');
}

function validateQuestion(q,live=true) {
 const spec=byId.get(q.id);
 assert(safe(q.prompt)&&/^Name .+\.$/.test(q.prompt),'Invalid prompt');
 if(live&&(q.template==='range'||q.template==='compass')){
  const expected=flightQuestion(atlas,q.id);
  assert(expected,'Invalid geography clue');
  assert.deepEqual(q,expected,'Question differs from its Wikidata coordinates');
 }else if(live)assert(spec&&q.prompt===spec.prompt&&q.template===spec.template,'Unapproved topic');
 assert(Array.isArray(q.answers)&&q.answers.length>=(live?MIN:30),'Too few answers');
 const exact=new Set(),counts=[0,0,0,0,0];
 q.answers.forEach((a,i)=>{
  assert(Array.isArray(a.aliases)&&Number.isInteger(a.tier)&&a.tier>=0&&a.tier<5);
  counts[a.tier]++;
  if(live){
   assert(validWiki(a.wiki)&&safe(decodeURIComponent(a.wiki.split('/wiki/')[1]).replaceAll('_',' ')),'Unsafe link');
   assert(Number.isInteger(a.langs)&&a.langs>0&&(!i||q.answers[i-1].langs>=a.langs),'Incorrect rank');
   assert(a.tier===Math.floor(i*5/q.answers.length),'Incorrect tier');
  }
  for(const s of [a.name,...a.aliases]){
   assert((safe(s)||(!live&&q.id==='moons'&&/^(Jupiter|Saturn) XXX$/.test(s)))&&clean(s),'Invalid label in '+q.id+': '+s);
   assert(!exact.has(clean(s)),'Duplicate label in '+q.id+': '+s);exact.add(clean(s));
  }
 });
 assert(counts.every(n=>n>=4),'Unbalanced tiers');
}
function checkBank(bank,daily) {
 const qs=new Map();
 for(const q of bank.questions){validateQuestion(q);assert(!qs.has(q.id));qs.set(q.id,q)}
 const seen=new Map();
 for(const day of Object.keys(bank.history).sort()){
  assert(date(day)===day,'Invalid UTC date');
  const slots=bank.history[day];
  assert(slots.length===N&&new Set(slots.map(k=>qs.get(k).template)).size===N,'Inconsistent template count');
  for(const id of slots){
   const p=qs.get(id).prompt;
   assert(!seen.has(p)||Date.parse(day)-seen.get(p)>LOOKBACK*DAY,'Repeated question');
   seen.set(p,Date.parse(day));
  }
 }
 assert(qs.size===seen.size&&qs.size>=N);
 assert.equal(daily.date,Object.keys(bank.history).sort().at(-1));
 assert.deepEqual(daily.questions,bank.history[daily.date].map(id=>qs.get(id)));
}
async function read(name){
 try{return JSON.parse(await readFile(join(dir,name+'.json'),'utf8'))}
 catch(e){if(e.code==='ENOENT')return null;throw e}
}
async function save(bank,daily){
 // Validate both serializations before any rename. The workflow pushes a single Git commit.
 const staged=[];
 try{
  for(const [name,obj] of [['bank',bank],['daily',daily]]){
   const file=join(dir,name+'.json'),tmp=file+'.'+process.pid+'.tmp';
   const old=await read(name);staged.push({tmp,file,old});
   await writeFile(tmp,JSON.stringify(obj)+'\n',{flag:'wx'});
  }
  checkBank(...await Promise.all(staged.map(async f=>JSON.parse(await readFile(f.tmp,'utf8')))));
  for(const f of staged){await rename(f.tmp,f.file);f.done=true}
 }catch(e){
  for(const f of staged)if(f.done){if(f.old)await writeFile(f.file,JSON.stringify(f.old)+'\n');else await unlink(f.file)}
  throw e;
 }finally{for(const f of staged)await unlink(f.tmp).catch(()=>{})}
}
async function main(){
 assert(templates.length>=40&&byId.size===pool.length&&pool.length>420);
 const check=process.argv.includes('--check');
 await mkdir(dir,{recursive:true});
 const fallback=await read('fallback');
 assert(fallback?.questions?.length===21&&new Set(fallback.questions.map(q=>q.id)).size===21);
 for(const q of fallback.questions)validateQuestion(q,false);
 const old=await read('daily'),existing=await read('bank');
 if(existing||old||check){assert(existing&&old,'Incomplete snapshot');checkBank(existing,old)}
 console.log(templates.length+' live templates, '+pool.length+' candidates + 2 computed templates from '+atlas.cities.length+' capitals. Snapshots verified.');
 if(check)return;
 const bank=existing||{questions:[],history:{}};
 const now=Date.now(),today=date(now),tomorrow=date(now+DAY);
 // Publish ahead of midnight. A manual first run also fills today's missing pack.
 let latest=old;
 // A snapshot may have been prepared on a later clock. Remove only future
 // seed dates beyond tomorrow in this working copy, prior to validation.
 if(old&&old.date>tomorrow){
  for(const d of Object.keys(bank.history))if(d>tomorrow)delete bank.history[d];
  const ids=new Set(Object.values(bank.history).flat());
  bank.questions=bank.questions.filter(q=>ids.has(q.id));
  latest=bank.history[tomorrow]?{date:tomorrow,questions:bank.history[tomorrow].map(id=>bank.questions.find(q=>q.id===id))}:null;
 }
 for(const day of [today,tomorrow]){
  if(bank.history[day])continue;
  const questions=await generate(day,bank.history);
  bank.history[day]=questions.map(q=>q.id);
  const fresh=new Set(bank.history[day]);
  bank.questions=bank.questions.filter(q=>!fresh.has(q.id)).concat(questions);
  if(!latest||latest.date<day)latest={date:day,questions};
 }
 if(latest===old){console.log('Already prepared.');return}
 checkBank(bank,latest);await save(bank,latest);
 console.log('Published locally through',latest.date);
}
if(process.argv[1]===fileURLToPath(import.meta.url))main().catch(e=>{console.error(e.message);process.exitCode=1});
export {atlas,drawFlight,flightQuestion,flightDistance,refine,templates,plan,collect,generate,validateQuestion,checkBank,clean};

