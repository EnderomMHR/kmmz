#!/usr/bin/env node
"use strict";
/* Line 42: check every imported course against the Excel-derived packed source.
   Validates actual service days, routes, variant signs and map/drawer matching. */
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const read=file=>fs.readFileSync(path.join(root,file),"utf8");
const json=file=>JSON.parse(read(file));
const route=require("../js/trip-route.js");
const panel=require("../js/course-panel.js");
const line=json("data/rozklady/linie/42.json");
const data=json("data/trips/042.json");
const source=read("data/import-sources/42-courses-packed.txt");
let checksum=2166136261;
for(const ch of source)checksum=Math.imul(checksum^ch.charCodeAt(0),16777619)>>>0;
assert.equal(checksum,2259674116,"Verify normalized Excel source integrity");
assert.equal(source.length,3102);
const groups={1:{headers:[],patterns:{}},2:{headers:[],patterns:{}}};
let current=0;
for(const l of source.split(/\r?\n/)){
 if(l==="DIRECTION 1"){current=1;continue;}
 if(l==="DIRECTION 2"){current=2;continue;}
 if(l.startsWith("HEADERS ")){groups[current].headers=l.slice(8).split(",");continue;}
 if(l.startsWith("PATTERN ")){
  const [id,offsets]=l.slice(8).split(" ");
  groups[current].patterns[id]=offsets;
  continue;
 }
 if(l&&!l.startsWith("#"))throw Error("Unknown source record: "+l);
}
assert.deepEqual([groups[1].headers.length,groups[2].headers.length],[60,59]);
assert.deepEqual([Object.keys(groups[1].patterns).length,Object.keys(groups[2].patterns).length],[8,6]);
assert.equal(line.line,"42");
assert.equal(data.line,"42");
assert.equal(data.trips.length,119);
assert.equal(data.route_patterns.length,14);
assert.deepEqual(line.directions.map(d=>d.route_stops.length),[36,36]);
assert.deepEqual(line.directions.map(d=>d.timetables.length),[36,36]);
assert.deepEqual(line.directions.map(d=>d.slug),["olkusz","chechlo"]);
assert.equal(new Set(data.trips.map(t=>t.trip_id)).size,119);
assert.deepEqual(Object.keys(line.directions[0].legend).sort(),["C","G","K"]);
assert.deepEqual(Object.keys(line.directions[1].legend).sort(),["C","G","R"]);
assert.equal(line.directions[0].variant_destinations.K,"Klucze Park");
assert.equal(line.directions[1].variant_destinations.R,"Ryczówek Pętla");
assert.equal(line.directions[1].variant_destinations.G,"Ryczówek Pętla");
assert.equal(line.directions[1].timetables[20].direction_override,"Ryczówek Pętla");
assert.equal(line.directions[1].direction_segments[1].from_stop_id,"2264");
assert.equal(line.directions[0].route_stops[27].stop_id,"0201");

const codes={r:"R",s:"S",n:"N",h:"SW"};
const day={R:"workday",S:"saturday",N:"sunday",SW:"holiday"};
const stamp=minute=>String(Math.floor(minute/60)).padStart(2,"0")+":"+
   String(minute%60).padStart(2,"0");
const trips=new Map(data.trips.map(t=>[t.trip_id,t]));
const boards=new Map();
const counts={R:0,S:0,N:0,SW:0};
const signCounts={};
let courseCount=0,stopTimes=0,departureCount=0;

function hasFeatures(direction,variant){
 if(direction===1)return {
  G:[1,4].includes(variant),
  C:[2,5].includes(variant),
  K:[3,4,5].includes(variant)
 };
 return {
  R:[1,2,3].includes(variant),
  C:variant===3,
  G:variant===2
 };
}
function signAt(direction,variant,position){
 const x=hasFeatures(direction,variant);
 if(direction===1)return (x.G&&position<=2?"G":"")+
  (x.C&&position<=3?"C":"")+
  (x.K&&position<19?"K":"");
 return (x.R&&(variant===2?position<=19:position<=28)?"R":"")+
  (x.C&&position<=24?"C":"")+
  (x.G&&position<=19?"G":"");
}

for(const dir of [1,2]){
 const d=line.directions[dir-1],stops=d.route_stops,group=groups[dir];
 for(const [key,pattern] of Object.entries(group.patterns)){
  assert.equal(pattern.length,72);
  const expected=[];
  for(let i=0;i<36;i++)if(pattern.slice(i*2,i*2+2)!=="--")expected.push(stops[i].stop_id);
  const p=data.route_patterns.find(x=>x.route_pattern_id==="042-"+dir+"-"+key);
  assert.ok(p,"Missing route pattern "+dir+" "+key);
  assert.equal(p.direction,dir);
  assert.equal(p.variant,key[0]);
  assert.deepEqual(p.stop_ids,expected);
 }
 for(const header of group.headers){
  assert.match(header,/^[0-9][a-z][rsnh][0-9a-z]{5}$/);
  assert.equal(header.length,8);
  const key=header.slice(0,2),variant=Number(header[0]),service=codes[header[2]],
    ordinal=parseInt(header.slice(3,5),36),first=parseInt(header.slice(5,8),36);
  assert.ok(service&&first<1440);
  const id="042-"+dir+"-"+variant+"-"+service+"-"+String(ordinal).padStart(2,"0");
  const actual=trips.get(id);
  assert.ok(actual,"Missing exact Excel ID "+id);
  assert.equal(actual.direction,dir);
  assert.equal(actual.variant,String(variant));
  assert.equal(actual.service_code,service);
  assert.equal(actual.route_pattern_id,"042-"+dir+"-"+key);
  const pattern=group.patterns[key];
  const expected=[];
  for(let i=0;i<36;i++){
   const fragment=pattern.slice(i*2,i*2+2);
   if(fragment==="--")continue;
   assert.match(fragment,/^[0-9a-z]{2}$/);
   const minute=first+parseInt(fragment,36);
   assert.ok(minute>=0&&minute<1440);
   expected.push({stop_sequence:i+1,stop_id:stops[i].stop_id,time:stamp(minute)});
  }
  assert.deepEqual(actual.stop_times,expected,"Excel stop/time mismatch "+id);
  assert.equal(route.findBoardingIndex(actual,expected[0].stop_id,expected[0].time),0);
  const rows=route.getTripStopRows(actual,line,new Map());
  assert.equal(rows.length,expected.length);
  assert.equal(panel.createJourneyRows(rows,0).length,expected.length);
  assert.ok(expected.every((p,i)=>!i||p.time>=expected[i-1].time));
  const ending=expected.at(-1),firstStop=expected[0];
  if(dir===1){
   assert.equal(firstStop.stop_id,(key==="0b"||key==="3a")?"2265":"2243");
   assert.equal(ending.stop_id,[3,4,5].includes(variant)?"0512":"0496");
  }else{
   assert.equal(firstStop.stop_id,(key==="0b"||key==="1b")?"0553":"0496");
   assert.equal(ending.stop_id,variant===0?"2265":"2243");
  }
  counts[service]++;
  courseCount++;
  stopTimes+=expected.length;
  for(const stop of expected.slice(0,-1)){
   const position=stop.stop_sequence-1;
   const letters=signAt(dir,variant,position);
   if(letters)signCounts[letters]=(signCounts[letters]||0)+1;
   const tb=d.timetables[position];
   assert.equal(tb.stop_id,stop.stop_id);
   assert.ok(tb.departures[day[service]]?.includes(stop.time+letters),
     "Wrong departure or symbols "+id+" "+stop.stop_id+" "+stop.time+letters);
   if(!boards.has(stop.stop_id))boards.set(stop.stop_id,json("data/odjazdy/"+stop.stop_id+".json"));
   const options=boards.get(stop.stop_id).departures.filter(item=>
     item.line==="42"&&item.day_type===day[service]&&item.time===stop.time&&
     item.direction_slug===d.slug);
   assert.equal(options.length,1,"Ambiguous or missing stop board departure "+id+" "+stop.stop_id);
   assert.deepEqual(options[0].symbols,[...letters]);
   const selected=route.findTripForDeparture(options[0],stop.stop_id,line,data);
   assert.equal(selected.trip?.trip_id,id,"Map/panel selected wrong course "+id+" "+selected.error);
   const boardingIndex=route.findBoardingIndex(actual,stop.stop_id,stop.time);
   assert.ok(boardingIndex>=0);
   const relative=panel.createJourneyRows(route.getTripStopRows(actual,line,new Map()),boardingIndex);
   assert.equal(relative[boardingIndex].duration,"0 min");
   assert.ok(relative.slice(0,boardingIndex).every(x=>x.past&&x.duration===""));
   departureCount++;
  }
 }
 for(const [i,t] of d.timetables.entries()){
  assert.equal(t.stop_id,stops[i].stop_id);
  assert.equal(t.file,stops[i].file);
  const html=read("rozklady/42/"+t.file);
  assert.ok(html.includes('data-course-available="true"'),"Course drawer not enabled "+t.file);
  assert.ok(html.includes("js/trip-route.js?v=20261205"));
  assert.ok(html.includes("js/course-panel.js?v=20261205"));
  if(t.arrival_only)assert.ok(html.includes("Przystanek końcowy"));
  const stopPage=read("przystanki/"+t.stop_id+".html");
  assert.ok(stopPage.includes("course-panel.js?v=20261205"));
 }
 assert.equal(d.timetables.at(-1).arrival_only,true);
 assert.deepEqual(d.timetables.at(-1).departures,{});
}
assert.equal(courseCount,119);
assert.equal(stopTimes,3203);
assert.equal(departureCount,3084);
assert.deepEqual(counts,{R:56,S:35,N:18,SW:10});
assert.deepEqual(signCounts,{G:18,GK:3,K:74,C:32,CK:4,RG:160,R:236,RC:144});
assert.ok(line.directions[0].timetables[0].departures.workday.includes("05:15GK"));
assert.ok(line.directions[0].timetables[0].departures.saturday.includes("14:00CK"));
assert.ok(line.directions[1].timetables[0].departures.workday.includes("04:32RG"));
assert.ok(line.directions[1].timetables[0].departures.workday.includes("12:30RC"));
assert.ok(line.directions[1].timetables[20].departures.workday.every(t=>!/[A-Za-z]/.test(t)));
assert.ok(line.directions[0].timetables[15].departures.workday.every(t=>!t.endsWith("G")));

const page=read("linie/42.html");
assert.ok(page.includes("../rozklady/42/0201-olkusz.html"));
assert.ok(!page.includes("../rozklady/41/0201-olkusz.html"));
for(const d of line.directions)for(const t of d.timetables)
 assert.ok(page.includes("../rozklady/42/"+t.file),"Route page doesn't link "+t.file);

console.log("OK line 42: 119 Excel courses, 3203 exact stop hours, 3084 stop departures, C/G/K/CK/GK/RG/RC, 14 patterns, map + drawer.");
