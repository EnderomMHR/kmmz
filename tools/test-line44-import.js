#!/usr/bin/env node
"use strict";
/* Source-to-publication regression for P.A.M. - Linia 44 (done).xlsx.
 * Tests all original Excel courses, 20 patterns, three repaired Excel
 * chronologies, SN=Saturday+Sunday, local letters, full generated pages,
 * chronological boards, map trip selection and slide-out course details.
 */
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const read=file=>fs.readFileSync(path.join(root,file),"utf8");
const get=file=>JSON.parse(read(file));
const route=require("../js/trip-route.js");
const panel=require("../js/course-panel.js");
const line=get("data/rozklady/linie/44.json");
const data=get("data/trips/044.json");
const repaired=get("data/import-sources/44-timing-corrections.json");
const original=read("data/import-sources/44-courses-packed.txt");
const parts=[{headers:[],patterns:{}},{headers:[],patterns:{}}];
let idx=-1;
for(const item of original.split(/\r?\n/)){
 if(item==="DIRECTION 1"){idx=0;continue;}
 if(item==="DIRECTION 2"){idx=1;continue;}
 if(item.startsWith("HEADERS ")){parts[idx].headers=item.slice(8).split(",");continue;}
 if(item.startsWith("PATTERN ")){
  const [key,pat]=item.slice(8).split(" ");
  parts[idx].patterns[key]=pat;
  continue;
 }
 if(item&&!item.startsWith("#"))throw Error("Unexpected original Excel source text "+item);
}
assert.equal(line.line,"44");
assert.equal(data.line,"44");
assert.deepEqual(parts.map(x=>x.headers.length),[49,49]);
assert.deepEqual(parts.map(x=>Object.keys(x.patterns).length),[10,10]);
assert.deepEqual(line.directions.map(d=>d.route_stops.length),[40,44]);
assert.deepEqual(line.directions.map(d=>d.timetables.length),[40,44]);
assert.deepEqual(line.directions.map(d=>d.slug),["chrzanow","zrodla"]);
assert.equal(data.trips.length,98);
assert.equal(data.route_patterns.length,20);
assert.equal(new Set(data.trips.map(x=>x.trip_id)).size,98);
assert.deepEqual(Object.keys(line.directions[0].legend).sort(),["H","V","W"]);
assert.deepEqual(Object.keys(line.directions[1].legend).sort(),["B","H","V","W"]);
assert.equal(line.directions[1].variant_destinations.B,"Brodła");
assert.equal(data.services.SN,"Soboty i niedziele");
assert.deepEqual(repaired.trip_ids.slice().sort(),[
 "044-2-3-R-15","044-2-5-R-13","044-2-5-R-14"
]);
assert.equal(repaired.shift_after_index_inclusive,15);
assert.equal(repaired.shift_minutes,6);

const svc={r:"R",b:"SN",h:"SW"};
const days={R:["workday"],SN:["saturday","sunday"],SW:["holiday"]};
const patterns={
  1:{0:"",1:"H",2:"V",3:"W",4:"HV",5:"WHV",6:"WH"},
  2:{0:"",1:"H",2:"V",3:"W",4:"VH",5:"VW",6:"B",7:"VB",8:"HB",9:"VHB"}
};
const markers={1:{W:"0353",H:"1026",V:"0092"},2:{V:"0119",H:"1026",W:"0358"}};
function lettersAt(d,flags,i){
 if(d===1)return (flags.includes("W")&&i<=28?"W":"")+
  (flags.includes("H")&&i<=32?"H":"")+
  (flags.includes("V")&&i<=35?"V":"");
 return (flags.includes("V")&&i<=5?"V":"")+
  (flags.includes("H")&&i<=9?"H":"")+
  (flags.includes("W")&&i<=11?"W":"")+
  (flags.includes("B")&&i<37?"B":"");
}
function readable(m){return String(Math.floor(m/60)).padStart(2,"0")+":"+
 String(m%60).padStart(2,"0");}
const tripById=new Map(data.trips.map(t=>[t.trip_id,t]));
const boards=new Map();
const services={R:0,SN:0,SW:0};
let courses=0,timepoints=0,sourceDepartures=0,publishedDepartures=0,repairedCount=0;
for(let d=1;d<=2;d++){
 const direction=line.directions[d-1],raw=parts[d-1],stops=direction.route_stops;
 for(const [key,pat] of Object.entries(raw.patterns)){
  assert.equal(pat.length,2*stops.length);
  const served=[];
  for(let i=0;i<stops.length;i++)if(pat.slice(2*i,2*i+2)!=="--")served.push(stops[i].stop_id);
  const item=data.route_patterns.find(p=>p.route_pattern_id==="044-"+d+"-"+key);
  assert.ok(item,"Pattern doesn't exist "+key);
  assert.equal(item.direction,d);
  assert.equal(item.variant,key[0]);
  assert.deepEqual(item.stop_ids,served,"Physical stop positions differ "+key);
 }
 for(const header of raw.headers){
  assert.match(header,/^\d[a-z][rbh][0-9a-z]{5}$/);
  assert.equal(header.length,8);
  const variant=Number(header[0]),patKey=header.slice(0,2),
   service=svc[header[2]],no=parseInt(header.slice(3,5),36),
   first=parseInt(header.slice(5,8),36);
  assert.ok(service&&no>=1&&first>=0&&first<1440);
  const id="044-"+d+"-"+variant+"-"+service+"-"+String(no).padStart(2,"0");
  const actual=tripById.get(id);
  assert.ok(actual,"Missing exact workbook course "+id);
  assert.equal(actual.direction,d);
  assert.equal(actual.variant,String(variant));
  assert.equal(actual.service_code,service);
  assert.equal(actual.route_pattern_id,"044-"+d+"-"+patKey);
  const pat=raw.patterns[patKey],expected=[];
  const repairedTrip=repaired.trip_ids.includes(id);
  for(let i=0;i<stops.length;i++){
   const fragment=pat.slice(2*i,2*i+2);
   if(fragment==="--")continue;
   assert.match(fragment,/^[0-9a-z]{2}$/);
   const originalMinute=first+parseInt(fragment,36);
   const minute=originalMinute+(repairedTrip&&i>=15?6:0);
   assert.ok(minute>=0&&minute<1440);
   expected.push({stop_sequence:i+1,stop_id:stops[i].stop_id,time:readable(minute)});
  }
  assert.deepEqual(actual.stop_times,expected,"Excel course times diverge from source "+id);
  assert.ok(expected.every((p,i)=>!i||p.time>=expected[i-1].time),"Trip would travel backwards in time "+id);
  assert.equal(route.findBoardingIndex(actual,expected[0].stop_id,expected[0].time),0);
  if(repairedTrip){
   assert.equal(d,2);
   assert.ok([3,5].includes(variant));
   assert.ok(expected.find(x=>x.stop_id==="0358").time<expected.find(x=>x.stop_id==="1022").time);
   repairedCount++;
  }
  let flags="";
  for(const [letter,stopId] of Object.entries(markers[d]))
   if(expected.some(x=>x.stop_id===stopId))flags+=letter;
  if(d===2&&expected.at(-1).stop_id==="1041")flags+="B";
  assert.equal(flags,patterns[d][variant],"Unexpected physical variant "+id);
  const rows=route.getTripStopRows(actual,line,new Map());
  assert.equal(rows.length,expected.length);
  const fullPanel=panel.createJourneyRows(rows,0);
  assert.equal(fullPanel.length,expected.length);
  assert.equal(fullPanel[0].duration,"0 min");
  assert.ok(fullPanel.every(r=>!r.past));
  courses++;
  services[service]++;
  timepoints+=expected.length;
  sourceDepartures+=expected.length-1;
  publishedDepartures+=(expected.length-1)*days[service].length;
  for(const stop of expected.slice(0,-1)){
   const i=stop.stop_sequence-1,letter=lettersAt(d,flags,i);
   for(const day of days[service]){
    const tb=direction.timetables[i];
    assert.equal(tb.stop_id,stop.stop_id);
    assert.ok(tb.departures[day]?.includes(stop.time+letter),
      "Missing timetable departure "+id+" "+stop.stop_id+" "+stop.time+letter+" "+day);
    if(!boards.has(stop.stop_id))boards.set(stop.stop_id,get("data/odjazdy/"+stop.stop_id+".json"));
    const items=boards.get(stop.stop_id).departures.filter(x=>
      x.line==="44"&&x.time===stop.time&&x.day_type===day&&x.direction_slug===direction.slug);
    assert.equal(items.length,1,"Chronological departure is missing or ambiguous: "+id+" "+stop.stop_id+" "+day);
    assert.deepEqual(items[0].symbols,[...letter],
      "Chronological board lost local variant symbols "+id+" "+stop.stop_id);
    const selected=route.findTripForDeparture(items[0],stop.stop_id,line,data);
    assert.equal(selected.trip?.trip_id,id,"Map/panel selected wrong course "+id+" "+selected.error);
    const boarding=route.findBoardingIndex(actual,stop.stop_id,stop.time);
    assert.ok(boarding>=0);
    const relative=panel.createJourneyRows(rows,boarding);
    assert.equal(relative[boarding].duration,"0 min");
    assert.ok(relative.slice(0,boarding).every(p=>p.past&&p.duration===""));
   }
  }
 }
 for(const tb of direction.timetables){
  const html=read("rozklady/44/"+tb.file);
  assert.ok(html.includes('data-course-available="true"'),"Course drawer disabled at "+tb.file);
  assert.ok(html.includes("js/trip-route.js?v=20261205"));
  assert.ok(html.includes("js/course-panel.js?v=20261205"));
  if(tb.arrival_only)assert.ok(html.includes("Przystanek końcowy"));
  const stopPage=read("przystanki/"+tb.stop_id+".html");
  assert.ok(stopPage.includes("course-panel.js?v=20261205"));
 }
 assert.equal(direction.timetables.at(-1).arrival_only,true);
 assert.deepEqual(direction.timetables.at(-1).departures,{});
}
assert.equal(courses,98);
assert.equal(timepoints,3484);
assert.equal(sourceDepartures,3386);
assert.equal(publishedDepartures,4552);
assert.deepEqual(services,{R:50,SN:34,SW:14});
assert.equal(repairedCount,3);
const newStop=line.directions[1].timetables.find(x=>x.stop_id==="3343");
assert.ok(newStop);
assert.deepEqual(Object.fromEntries(Object.entries(newStop.departures).map(([k,v])=>[k,v.length])),
 {workday:25,saturday:17,sunday:17,holiday:7});
const newStopBoard=get("data/odjazdy/3343.json");
assert.equal(newStopBoard.departures.filter(x=>x.line==="44").length,66);
assert.equal(newStopBoard.served_lines.filter(x=>x.line==="44").length,1);
assert.ok(read("przystanki/3343.html").includes('href="../rozklady/44/3343-zrodla.html"'));
const geo=get("data/stops/babice-alwernia.geojson");
const stop3343=geo.features.find(x=>x.properties.stop_id==="3343");
assert.deepEqual(stop3343.geometry.coordinates,[19.53112,50.07751]);
const routePage=read("linie/44.html");
assert.ok(routePage.includes("../rozklady/44/3343-zrodla.html"));
for(const d of line.directions)for(const x of d.timetables)
 assert.ok(routePage.includes("../rozklady/44/"+x.file));
console.log("OK line 44: 98 Excel trips; 3484 source timepoints; 4552 visible departures incl SN; 20 patterns; local W/H/V/B; 3 repaired W detours; stop 3343; all map + drawer matches.");
