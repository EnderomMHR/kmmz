#!/usr/bin/env node
"use strict";
/* Validate line 43 against all 56 Excel-derived courses; all HTML boards and
 * the exact trip selected by KMMZ's public map/course details panel. */
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const read=file=>fs.readFileSync(path.join(root,file),"utf8");
const get=file=>JSON.parse(read(file));
const tripRoute=require("../js/trip-route.js");
const coursePanel=require("../js/course-panel.js");

const line=get("data/rozklady/linie/43.json");
const trips=get("data/trips/043.json");
const source=read("data/import-sources/43-courses-packed.txt");
let checksum=2166136261;
for(const ch of source)checksum=Math.imul(checksum^ch.charCodeAt(0),16777619)>>>0;
assert.equal(checksum,2847047287,"Excel source checksum changed");
assert.equal(source.length,1127);
const groups=[{headers:[],pattern:null},{headers:[],pattern:null}];
let direction=-1;
for(const entry of source.split(/\r?\n/)){
 if(entry==="DIRECTION 1"){direction=0;continue;}
 if(entry==="DIRECTION 2"){direction=1;continue;}
 if(entry.startsWith("HEADERS ")){groups[direction].headers=entry.slice(8).split(",");continue;}
 if(entry.startsWith("PATTERN ")){groups[direction].pattern=entry.slice(8);continue;}
 if(entry&&!entry.startsWith("#"))throw Error("Unrecognized workbook record "+entry);
}

assert.equal(line.line,"43");
assert.equal(trips.line,"43");
assert.equal(line.directions.length,2);
assert.equal(trips.trips.length,56);
assert.equal(trips.route_patterns.length,2);
assert.equal(new Set(trips.trips.map(t=>t.trip_id)).size,56);
assert.deepEqual(line.directions.map(d=>d.name),["Olkusz Orzeszkowej","Klucze Osada"]);
assert.deepEqual(line.directions.map(d=>d.slug),["olkusz","klucze"]);
assert.deepEqual(line.directions.map(d=>d.route_stops.length),[24,24]);
assert.deepEqual(line.directions.map(d=>d.timetables.length),[24,24]);
assert.deepEqual(line.directions.map(d=>d.legend),[{},{}]);
assert.deepEqual(groups.map(g=>g.headers.length),[28,28]);

const svc={r:"R",s:"S",n:"N",h:"SW"};
const day={R:"workday",S:"saturday",N:"sunday",SW:"holiday"};
const format=m=>String(Math.floor(m/60)).padStart(2,"0")+":"+
 String(m%60).padStart(2,"0");
const courseById=new Map(trips.trips.map(t=>[t.trip_id,t]));
const stopData=new Map();
const counts={R:0,S:0,N:0,SW:0};
let seen=0,totalTimepoints=0,allDepartures=0;

for(const dir of [1,2]){
 const d=line.directions[dir-1],raw=groups[dir-1],stops=d.route_stops;
 assert.equal(raw.pattern.length,48);
 const offsets=Array.from({length:24},(_,i)=>parseInt(raw.pattern.slice(i*2,i*2+2),36));
 assert.equal(offsets[0],0);
 assert.equal(offsets.at(-1),dir===1?33:37);
 assert.ok(offsets.every((t,i)=>Number.isInteger(t)&&(i===0||t>=offsets[i-1])));
 const pattern=trips.route_patterns.find(p=>p.route_pattern_id==="043-"+dir+"-0");
 assert.ok(pattern);
 assert.equal(pattern.direction,dir);
 assert.equal(pattern.variant,"0");
 assert.deepEqual(pattern.stop_ids,stops.map(s=>s.stop_id));

 for(const code of raw.headers){
  assert.match(code,/^0[rsnh][0-9a-z]{5}$/);
  assert.equal(code.length,7);
  const service=svc[code[1]];
  const number=parseInt(code.slice(2,4),36);
  const start=parseInt(code.slice(4,7),36);
  assert.ok(service&&number>=1&&start>=0&&start+offsets.at(-1)<1440);
  const id="043-"+dir+"-0-"+service+"-"+String(number).padStart(2,"0");
  const actual=courseById.get(id);
  assert.ok(actual,"Missing exact workbook course "+id);
  assert.equal(actual.direction,dir);
  assert.equal(actual.variant,"0");
  assert.equal(actual.service_code,service);
  assert.equal(actual.route_pattern_id,pattern.route_pattern_id);
  const expected=stops.map((stop,pos)=>({
   stop_sequence:pos+1,
   stop_id:stop.stop_id,
   time:format(start+offsets[pos])
  }));
  assert.deepEqual(actual.stop_times,expected,"Workbook times/routes changed "+id);
  assert.equal(tripRoute.findBoardingIndex(actual,expected[0].stop_id,expected[0].time),0);

  const fullRows=tripRoute.getTripStopRows(actual,line,new Map());
  assert.equal(fullRows.length,24);
  const fullPanel=coursePanel.createJourneyRows(fullRows,0);
  assert.equal(fullPanel.length,24);
  assert.equal(fullPanel[0].duration,"0 min");
  assert.equal(fullPanel.at(-1).duration,(dir===1?33:37)+" min");
  assert.equal(expected.at(-1).stop_id,dir===1?"0496":"0555");

  seen++;counts[service]++;totalTimepoints+=expected.length;
  for(const stop of expected.slice(0,-1)){
   const current=stops[stop.stop_sequence-1];
   assert.ok(d.timetables[stop.stop_sequence-1].departures[day[service]]?.includes(stop.time),
      "Missing timetable departure "+id+" "+current.stop_id+" "+stop.time);
   if(!stopData.has(current.stop_id))
     stopData.set(current.stop_id,get("data/odjazdy/"+current.stop_id+".json"));
   const board=stopData.get(current.stop_id);
   const found=board.departures.filter(item=>
     item.line==="43" && item.day_type===day[service] &&
     item.time===stop.time && item.direction_slug===d.slug);
   assert.equal(found.length,1,"Missing or ambiguous chronological departure "+id+" "+current.stop_id);
   assert.deepEqual(found[0].symbols,[],"Line 43 must have no variant letters");
   assert.equal(found[0].display_direction,d.name);
   const matched=tripRoute.findTripForDeparture(found[0],current.stop_id,line,trips);
   assert.equal(matched.trip?.trip_id,id,"Map/panel failed matching "+id+": "+matched.error);
   const ix=tripRoute.findBoardingIndex(actual,current.stop_id,stop.time);
   assert.equal(ix,stop.stop_sequence-1);
   const journey=coursePanel.createJourneyRows(fullRows,ix);
   assert.equal(journey[ix].duration,"0 min");
   assert.ok(journey.slice(0,ix).every(s=>s.past&&s.duration===""));
   assert.equal(journey.at(-1).duration,(offsets.at(-1)-offsets[ix])+" min");
   allDepartures++;
  }
 }

 for(const [index,t] of d.timetables.entries()){
  assert.equal(t.stop_id,stops[index].stop_id);
  assert.equal(t.file,stops[index].file);
  for(const times of Object.values(t.departures))
    assert.ok(times.every(time=>/^\d\d:\d\d$/.test(time)),"Unexpected line 43 variant letter "+t.file);
  const html=read("rozklady/43/"+t.file);
  assert.ok(html.includes('data-course-available="true"'),"Course panel disabled on "+t.file);
  assert.ok(html.includes("course-panel.js?v=20261205"));
  assert.ok(html.includes("trip-route.js?v=20261205"));
  if(t.arrival_only)assert.ok(html.includes("Przystanek końcowy"));
  else assert.ok(!html.includes("<div class=\"legend\">"),"Unexpected variant legend "+t.file);
 }
 assert.equal(d.timetables.at(-1).arrival_only,true);
 assert.deepEqual(d.timetables.at(-1).departures,{});
}
assert.equal(seen,56);
assert.equal(totalTimepoints,1344);
assert.equal(allDepartures,1288);
assert.deepEqual(counts,{R:22,S:16,N:10,SW:8});
const routePage=read("linie/43.html");
for(const d of line.directions)for(const stop of d.route_stops)
 assert.ok(routePage.includes("../rozklady/43/"+stop.file),"Route page lacks "+stop.file);
for(const id of ["0510","0496","0555","0201","0227"]){
 const html=read("przystanki/"+id+".html");
 assert.ok(html.includes("course-panel.js?v=20261205"));
}
console.log("OK line 43: 56 exact Excel courses, 1344 stop times, 1288 no-variant departures, 48 pages, map + drawer.");
