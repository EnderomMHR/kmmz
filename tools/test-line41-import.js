#!/usr/bin/env node
"use strict";
/* Line 41 exact regression: packed source from P.A.M. - Linia 41.xlsx,
 * per-stop B/P/BP relevance, correct Sunday service, real maps and drawer. */
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const read=file=>fs.readFileSync(path.join(root,file),"utf8");
const get=file=>JSON.parse(read(file));
const route=require("../js/trip-route.js");
const panel=require("../js/course-panel.js");
const line=get("data/rozklady/linie/41.json");
const data=get("data/trips/041.json");
const source=read("data/import-sources/41-courses-packed.txt").split(/\r?\n/);
const sets={1:{headers:[],patterns:{}},2:{headers:[],patterns:{}}};
let active=null;
for(const item of source) {
 if(!item||item.startsWith("#"))continue;
 if(item.startsWith("DIRECTION ")){active=sets[Number(item.slice(-1))];continue;}
 assert.ok(active);
 if(item.startsWith("HEADERS ")){active.headers=item.slice(8).split(",");continue;}
 if(item.startsWith("PATTERN ")) {
   const [key,pat]=item.slice(8).split(" ");
   active.patterns[key]=pat;
   continue;
 }
 throw new Error("Unrecognized source record "+item);
}
assert.equal(line.line,"41");
assert.equal(data.line,"41");
assert.equal(data.trips.length,65);
assert.equal(data.route_patterns.length,9);
assert.deepEqual(line.directions.map(d=>d.route_stops.length),[28,28]);
assert.deepEqual(line.directions.map(d=>d.timetables.length),[28,28]);
assert.deepEqual(line.directions.map(d=>d.slug),["olkusz","klucze"]);
assert.equal(new Set(data.trips.map(x=>x.trip_id)).size,65);
assert.deepEqual(sets[1].headers.length,32);
assert.deepEqual(sets[2].headers.length,33);
assert.deepEqual(Object.keys(line.directions[0].legend).sort(),["B","P"]);
assert.deepEqual(Object.keys(line.directions[1].legend).sort(),["B","P"]);
const svc={r:"R",s:"S",n:"N",h:"SW"},day={R:"workday",S:"saturday",N:"sunday",SW:"holiday"};
const stamp=n=>String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
const byId=new Map(data.trips.map(t=>[t.trip_id,t]));
const stopData=new Map();
const counts={R:0,S:0,N:0,SW:0};
let trips=0,times=0,departures=0;
for(let d=1;d<=2;d++) {
 const direction=line.directions[d-1],stops=direction.route_stops;
 assert.equal(sets[d].headers.length,d===1?32:33);
 for(const key of ["0","1","2","3"])assert.equal(sets[d].patterns[key]?.length,56);
 for(const entry of sets[d].headers) {
  assert.equal(entry.length,7);
  const variant=Number(entry[0]),service=svc[entry[1]];
  const no=parseInt(entry.slice(2,4),36),first=parseInt(entry.slice(4,7),36);
  assert.ok(service&&no>=1&&first>=0&&first<1440);
  const id="041-"+d+"-"+variant+"-"+service+"-"+String(no).padStart(2,"0");
  const anomaly=id==="041-2-0-R-11";
  const actualVariant=anomaly?1:variant;
  const compressed=sets[d].patterns[actualVariant];
  const reconstructed=[];
  for(let i=0;i<28;i++) {
   const offset=compressed.slice(2*i,2*i+2);
   if(offset==="--")continue;
   assert.match(offset,/^[a-z0-9]{2}$/);
   reconstructed.push({
      stop_sequence:i+1,
      stop_id:stops[i].stop_id,
      time:stamp(first+parseInt(offset,36))
   });
  }
  const trip=byId.get(id);
  assert.ok(trip,"Missing Excel trip "+id);
  assert.equal(trip.direction,d);
  assert.equal(trip.variant,String(variant));
  assert.equal(trip.service_code,service);
  assert.deepEqual(trip.stop_times,reconstructed,"Wrong stops or hours "+id);
  assert.equal(reconstructed[0].stop_sequence,1);
  assert.equal(reconstructed.at(-1).stop_sequence,28);
  const matchedPattern=data.route_patterns.find(p=>p.route_pattern_id===trip.route_pattern_id);
  assert.deepEqual(matchedPattern.stop_ids,reconstructed.map(x=>x.stop_id));
  assert.equal(matchedPattern.direction,d);
  const hasB=reconstructed.some(x=>x.stop_id===(d===1?"2174":"2173"));
  const hasP=reconstructed.some(x=>x.stop_id===(d===1?"2204":"0686"));
  assert.equal(hasB,actualVariant===1||actualVariant===3);
  assert.equal(hasP,actualVariant===2||actualVariant===3);
  assert.equal(route.findBoardingIndex(trip,reconstructed[0].stop_id,reconstructed[0].time),0);
  const rows=route.getTripStopRows(trip,line,new Map());
  assert.equal(panel.createJourneyRows(rows,0).length,reconstructed.length);
  for(const s of reconstructed.slice(0,-1)) {
    const pos=s.stop_sequence-1;
    const sym=(hasB&&(d===1?pos<3:pos<=22)?"B":"")+
      (hasP&&(d===1?pos<=5:pos<=11)?"P":"");
    const timetable=direction.timetables[pos];
    assert.equal(timetable.stop_id,s.stop_id);
    assert.ok(timetable.departures[day[service]]?.includes(s.time+sym),
      "Missing timetable time/symbol "+id+" "+s.stop_id+" "+s.time+sym);
    if(!stopData.has(s.stop_id))stopData.set(s.stop_id,get("data/odjazdy/"+s.stop_id+".json"));
    const matches=stopData.get(s.stop_id).departures.filter(item=>
      item.line==="41"&&item.day_type===day[service]&&item.time===s.time&&
      item.direction_slug===direction.slug);
    assert.equal(matches.length,1,"Chronological departure missing "+id+" "+s.stop_id);
    assert.deepEqual(matches[0].symbols,[...sym]);
    const found=route.findTripForDeparture(matches[0],s.stop_id,line,data);
    assert.equal(found.trip?.trip_id,id,"Map/drawer mismatch "+id+" "+s.stop_id+" "+found.error);
    const boarding=route.findBoardingIndex(found.trip,s.stop_id,s.time);
    assert.ok(boarding>=0);
    const relative=panel.createJourneyRows(route.getTripStopRows(found.trip,line,new Map()),boarding);
    assert.equal(relative[boarding].duration,"0 min");
    assert.ok(relative.slice(0,boarding).every(r=>r.past&&r.duration===""));
    departures++;
  }
  trips++;counts[service]++;times+=reconstructed.length;
 }
 for(const timetable of direction.timetables){
   const html=read("rozklady/41/"+timetable.file);
   assert.ok(html.includes('data-course-available="true"'));
   assert.ok(html.includes("course-panel.js?v=20261205"));
   assert.ok(html.includes("trip-route.js?v=20261205"));
   if(timetable.arrival_only)assert.ok(html.includes("Przystanek końcowy"));
   const board=read("przystanki/"+timetable.stop_id+".html");
   assert.ok(board.includes("course-panel.js?v=20261205"));
 }
 assert.equal(direction.timetables.at(-1).arrival_only,true);
 assert.deepEqual(direction.timetables.at(-1).departures,{});
}
assert.equal(trips,65);
assert.equal(times,1484);
assert.equal(departures,1419);
assert.deepEqual(counts,{R:22,S:20,N:16,SW:7});
// The user's Excel has eight Sunday columns with a mistyped -S- code.
for(let n=1;n<=8;n++){
 const trip=data.trips.find(t=>t.trip_id==="041-2-"+({1:0,2:2,3:3,4:1,5:0,6:0,7:0,8:0})[n]+"-N-"+String(n).padStart(2,"0"));
 assert.equal(trip?.service_code,"N","Sunday must never be treated as Saturday");
}
assert.equal(data.trips.find(t=>t.trip_id==="041-2-0-R-11")?.route_pattern_id,"041-2-0-p2");
const left=line.directions[0].timetables;
const right=line.directions[1].timetables;
assert.ok(left[0].departures.workday.includes("13:54BP"));
assert.ok(right[0].departures.workday.includes("10:05BP"));
assert.ok(right[0].departures.workday.includes("21:00B"));
assert.ok(!left[5].departures.workday.some(x=>x.endsWith("B")));
assert.ok(!left[7].departures.workday.some(x=>x.endsWith("P")));
assert.ok(!right[12].departures.workday.some(x=>x.endsWith("P")));
assert.ok(!right[24].departures.workday.some(x=>x.endsWith("B")));
const allIds=line.directions.flatMap(d=>d.route_stops.map(s=>s.stop_id));
assert.ok(allIds.every(id=>/^\d{4}$/.test(id)));
const page=read("linie/41.html");
for(const d of line.directions)for(const t of d.timetables)
 assert.ok(page.includes("../rozklady/41/"+t.file));
console.log("OK line 41: 65 Excel courses, 1484 timepoints, 1419 departures, B/P/BP per relevant stop; Sunday ID corrections; B route exception; map and drawer.");
