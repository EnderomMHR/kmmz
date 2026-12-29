#!/usr/bin/env node
"use strict";
/* Independently verify all 84 Excel trips and the generated public pages. */
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const read=file=>fs.readFileSync(path.join(root,file),"utf8");
const get=file=>JSON.parse(read(file));
const route=require("../js/trip-route.js");
const panel=require("../js/course-panel.js");
const line=get("data/rozklady/linie/40.json");
const data=get("data/trips/040.json");
const audit=read("data/import-sources/40-courses-packed.txt").split(/\r?\n/);
const sources={1:{headers:"",patterns:{}},2:{headers:"",patterns:{}}};
let active=null;
for(const item of audit) {
  if(item.startsWith("#")||!item)continue;
  if(item.startsWith("DIRECTION ")){active=sources[Number(item.slice(-1))];continue;}
  assert.ok(active);
  if(item.startsWith("HEADERS ")){active.headers=item.slice(8);continue;}
  if(item.startsWith("PATTERN ")) {
    const [v,s]=item.slice(8).split(" ");
    active.patterns[v]=s;
    continue;
  }
  throw new Error("Unrecognized audit source entry "+item);
}
assert.equal(line.line,"40");
assert.equal(data.line,"40");
assert.deepEqual(line.directions.map(d=>d.route_stops.length),[34,34]);
assert.deepEqual(line.directions.map(d=>d.timetables.length),[34,34]);
assert.deepEqual(line.directions.map(d=>d.slug),["przeciszow","zaborze"]);
assert.equal(data.trips.length,84);
assert.equal(data.route_patterns.length,6);
assert.equal(new Set(data.trips.map(t=>t.trip_id)).size,84);
assert.equal(line.directions[0].variant_destinations.O,"Oświęcim Dwory Pętla");
assert.equal(line.directions[0].variant_destinations.D,"Dwory Drugie Pętla");
assert.deepEqual(line.directions[1].variant_destinations,{});
assert.deepEqual(line.directions[1].legend,{});
const service={r:"R",s:"S",n:"N",h:"SW"};
const day={R:"workday",S:"saturday",N:"sunday",SW:"holiday"};
const stamp=n=>String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
const tripsById=new Map(data.trips.map(t=>[t.trip_id,t]));
const byStopCache=new Map();
const counts={R:0,S:0,N:0,SW:0};
let seen=0,total=0,departures=0;
for(let direction=1;direction<=2;direction++) {
  const d=line.directions[direction-1],stops=d.route_stops;
  const headers=sources[direction].headers.split(",");
  assert.equal(headers.length,42);
  for(const v of ["0","1","2"]) {
    const pattern=sources[direction].patterns[v];
    assert.equal(pattern.length,68);
    const ids=[];
    for(let i=0;i<34;i++)if(pattern.slice(i*2,i*2+2)!=="--")ids.push(stops[i].stop_id);
    const routePattern=data.route_patterns.find(p=>p.route_pattern_id==="040-"+direction+"-"+v);
    assert.deepEqual(routePattern.stop_ids,ids);
  }
  for(const header of headers) {
    assert.equal(header.length,7);
    const v=header[0],code=service[header[1]];
    const seq=parseInt(header.slice(2,4),36),first=parseInt(header.slice(4,7),36);
    assert.ok(code&&seq>0&&first>=0&&first<1440);
    const id="040-"+direction+"-"+v+"-"+code+"-"+String(seq).padStart(2,"0");
    const trip=tripsById.get(id);
    assert.ok(trip,"Missing course "+id);
    const offsets=sources[direction].patterns[v];
    const expected=[];
    for(let i=0;i<34;i++) {
      const pair=offsets.slice(i*2,i*2+2);
      if(pair==="--")continue;
      expected.push({stop_sequence:i+1,stop_id:stops[i].stop_id,time:stamp(first+parseInt(pair,36))});
    }
    assert.deepEqual(trip.stop_times,expected,"Changed Excel times "+id);
    assert.equal(trip.direction,direction);
    assert.equal(trip.variant,v);
    assert.equal(trip.service_code,code);
    assert.equal(trip.route_pattern_id,"040-"+direction+"-"+v);
    const start=direction===1?"2092":({0:"1846",1:"1790",2:"0616"})[v];
    const last=direction===1?({0:"1846",1:"1790",2:"0616"})[v]:"2092";
    assert.equal(expected[0].stop_id,start);
    assert.equal(expected.at(-1).stop_id,last);
    assert.equal(route.findBoardingIndex(trip,start,expected[0].time),0);
    assert.equal(panel.createJourneyRows(route.getTripStopRows(trip,line,new Map()),0).length,expected.length);
    counts[code]++;
    seen++;
    total+=expected.length;
    for(const s of expected.slice(0,-1)) {
      const sym=direction===1?(v==="1"?"D":v==="2"?"O":""):"";
      const table=d.timetables[s.stop_sequence-1];
      assert.ok(table.departures[day[code]].includes(s.time+sym),"Wrong symbol/time "+id+" "+s.stop_id);
      if(!byStopCache.has(s.stop_id))byStopCache.set(s.stop_id,get("data/odjazdy/"+s.stop_id+".json"));
      const occurrences=byStopCache.get(s.stop_id).departures.filter(t=>
        t.line==="40" && t.day_type===day[code] && t.time===s.time &&
        t.direction_slug===d.slug);
      assert.equal(occurrences.length,1,"Chronological departure missing "+id+" "+s.stop_id);
      assert.deepEqual(occurrences[0].symbols,sym?[sym]:[]);
      const found=route.findTripForDeparture(occurrences[0],s.stop_id,line,data);
      assert.equal(found.trip?.trip_id,id,"Wrong course in map/drawer "+id+" "+found.error);
      const ix=route.findBoardingIndex(found.trip,s.stop_id,s.time);
      assert.ok(ix>=0);
      const rows=panel.createJourneyRows(route.getTripStopRows(found.trip,line,new Map()),ix);
      assert.equal(rows[ix].duration,"0 min");
      assert.ok(rows.slice(0,ix).every(row=>row.past&&row.duration===""));
      departures++;
    }
  }
  for(const t of d.timetables) {
    const html=read("rozklady/40/"+t.file);
    assert.ok(html.includes('data-course-available="true"'),"Panel missing "+t.file);
    assert.ok(html.includes("course-panel.js?v=20261205"));
    assert.ok(html.includes("trip-route.js?v=20261205"));
    if(t.arrival_only)assert.ok(html.includes("Przystanek końcowy"));
  }
  assert.equal(d.timetables.at(-1).arrival_only,true);
  assert.deepEqual(d.timetables.at(-1).departures,{});
}
assert.equal(seen,84);
assert.equal(total,2376);
assert.equal(departures,2292);
assert.deepEqual(counts,{R:40,S:18,N:18,SW:8});
const first=line.directions[0].timetables[0];
assert.ok(first.departures.workday.includes("06:24D"));
assert.ok(first.departures.workday.includes("07:20O"));
assert.ok(line.directions[1].timetables.every(t=>
 Object.values(t.departures).flat().every(time=>!/[A-Za-z]/.test(time))));
const page40=read("linie/40.html");
for(const d of line.directions)for(const t of d.timetables)
 assert.ok(page40.includes("../rozklady/40/"+t.file));
for(const id of ["2092","1846","0616","1790"]) {
 const html=read("przystanki/"+id+".html");
 assert.ok(html.includes("course-panel.js?v=20261205"));
}
console.log("OK line 40: 84 Excel trips, 2376 stop times, 2292 departures, correct O/D direction only, map and drawer.");
