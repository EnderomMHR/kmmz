#!/usr/bin/env node
"use strict";
/* Verify every line 4 course against the normalized, lossless Excel source and
 * the generated timetable/chronological pages (including old variant letters).
 */
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const get=f=>JSON.parse(fs.readFileSync(path.join(root,f),"utf8"));
const read=f=>fs.readFileSync(path.join(root,f),"utf8");
const route=require("../js/trip-route.js");
const panel=require("../js/course-panel.js");
const line=get("data/rozklady/linie/4.json");
const data=get("data/trips/004.json");
const raw=read("data/import-sources/4-courses-packed.txt").split(/\r?\n/);
const records=[[],[]];let idx=-1;
for(const s of raw){
  if(s==="DIRECTION 1"){idx=0;continue;}
  if(s==="DIRECTION 2"){idx=1;continue;}
  if(!s||s.startsWith("#"))continue;
  assert.ok(idx>=0,"Unexpected source header");
  records[idx].push(s);
}
assert.deepEqual(records.map(r=>r.length),[77,78]);
assert.equal(line.directions.length,2);
assert.deepEqual(line.directions.map(d=>d.route_stops.length),[39,40]);
assert.deepEqual(line.directions.map(d=>d.timetables.length),[39,40]);
assert.deepEqual(line.directions.map(d=>d.slug),["libiaz","trzebinia"]);
assert.equal(data.trips.length,155);
assert.equal(data.trips.reduce((a,t)=>a+t.stop_times.length,0),3597);
assert.equal(new Set(data.trips.map(t=>t.trip_id)).size,155);
assert.deepEqual([...new Set(line.directions.flatMap(d=>d.route_stops.map(s=>s.stop_id)))].length,77);
const variants1={0:"Libiąż Kopalnia Janina",1:"Chełmek Młyny",2:"Libiąż Oświęcimska Cmentarz",3:"Libiąż Kopalnia Janina",4:"Chełmek Młyny",5:"Libiąż Oświęcimska Cmentarz"};
const variants2={0:"Trzebinia Dworzec PKP",1:"Chrzanów Dworzec Autobusowy",2:"Trzebinia Dworzec PKP",3:"Młoszowa Florkiewicza",4:"Młoszowa Florkiewicza"};
function symbols(direction,variant,pos){
  let s="";
  if(direction===1){
    if([1,4].includes(variant)&&pos<19)s+="C";
    if([2,5].includes(variant)&&pos<25)s+="L";
    if([3,4,5].includes(variant)&&pos<8)s+="V";
  }else{
    if(variant===1&&pos<29)s+="C";
    if([3,4].includes(variant)&&pos<34)s+="M";
    if([2,4].includes(variant)&&pos<=30)s+="V";
  }
  return s;
}
const tripById=new Map(data.trips.map(t=>[t.trip_id,t]));
const days={r:"R",s:"S",n:"N",h:"SW"};
const dayType={R:"workday",S:"saturday",N:"sunday",SW:"holiday"};
const dayCounts={R:0,S:0,N:0,SW:0};
let checkedTimes=0,checkedDepartures=0;
for(let dir=1;dir<=2;dir++){
  const d=line.directions[dir-1],stops=d.route_stops;
  for(const entry of records[dir-1]){
    assert.equal(entry.length,7+2*stops.length,"Bad normalized row length");
    const v=Number(entry[0]),service=days[entry[1]],
      ordinal=parseInt(entry.slice(2,4),36),first=parseInt(entry.slice(4,7),36);
    assert.ok(service&&Number.isInteger(ordinal)&&first>=0&&first<1440);
    const id="004-"+dir+"-"+v+"-"+service+"-"+String(ordinal).padStart(2,"0");
    const trip=tripById.get(id);
    assert.ok(trip,"Missing Excel course "+id);
    assert.equal(trip.direction,dir);
    assert.equal(trip.variant,String(v));
    assert.equal(trip.service_code,service);
    dayCounts[service]++;
    const expected=[];
    for(let i=0;i<stops.length;i++){
      const fragment=entry.slice(7+2*i,9+2*i);
      if(fragment==="--")continue;
      assert.match(fragment,/^[0-9a-z]{2}$/);
      const minute=first+parseInt(fragment,36);
      const tm=String(Math.floor(minute/60)).padStart(2,"0")+":"+
        String(minute%60).padStart(2,"0");
      expected.push({stop_sequence:i+1,stop_id:stops[i].stop_id,time:tm});
    }
    assert.deepEqual(trip.stop_times,expected,"Excel stop times changed: "+id);
    checkedTimes+=expected.length;
    const dest=(dir===1?variants1:variants2)[v];
    assert.equal(stops[expected.at(-1).stop_sequence-1].stop_name,dest);
    const pattern=data.route_patterns.find(p=>p.route_pattern_id===trip.route_pattern_id);
    assert.ok(pattern,"Missing route pattern "+id);
    assert.deepEqual(pattern.stop_ids,expected.map(x=>x.stop_id));
    const last=expected.length-1;
    for(const [j,st] of expected.entries()){
      if(j===last)continue; // Arrival is NOT a departure.
      const pos=st.stop_sequence-1,timetable=d.timetables[pos];
      assert.equal(timetable.stop_id,st.stop_id);
      const rawTime=st.time+symbols(dir,v,pos);
      assert.ok(timetable.departures[dayType[service]]?.includes(rawTime),
        "Missing scheduled departure "+id+" "+st.stop_id+" "+rawTime);
      checkedDepartures++;
    }
    // Every scheduled course must work in the map and slide-out details panel.
    const firstStop=expected[0],initial=route.findBoardingIndex(trip,firstStop.stop_id,firstStop.time);
    assert.equal(initial,0);
    const rows=route.getTripStopRows(trip,line,new Map());
    assert.equal(rows.length,expected.length);
    assert.ok(panel.createJourneyRows(rows,initial).at(-1).duration.endsWith(" min"));
  }
}
assert.deepEqual(dayCounts,{R:58,S:45,N:34,SW:18});
assert.equal(checkedTimes,3597);
assert.equal(checkedDepartures,3442);
for(const [dir,terminalId,normalStart] of [[1,"0377","0086"],[2,"0078","0377"]]){
 const d=line.directions[dir-1],final=d.timetables.at(-1);
 assert.equal(final.stop_id,terminalId);
 assert.equal(final.arrival_only,true);
 assert.deepEqual(final.departures,{});
 assert.equal(d.timetables[0].stop_id,normalStart);
}
const d1=line.directions[0].timetables;
const d2=line.directions[1].timetables;
const time=(d,stop,day)=>d.find(t=>t.stop_id===stop)?.departures[day]||[];
assert.ok(time(d1,"0086","workday").includes("05:54CV"));
assert.ok(time(d1,"0089","saturday").includes("15:30LV"));
assert.ok(time(d1,"0092","holiday").includes("14:04C"));
assert.ok(!time(d1,"0092","holiday").includes("14:05C"));
assert.ok(time(d2,"0377","workday").includes("12:45MV"));
assert.ok(time(d2,"0119","workday").includes("13:34M"));
assert.ok(!time(d2,"0122","workday").some(x=>/[CLMV]/.test(x)));
for(const p of [
 "rozklady/4/0086-libiaz.html",
 "rozklady/4/0092-libiaz.html",
 "rozklady/4/0377-libiaz.html",
 "rozklady/4/0377-trzebinia.html",
 "rozklady/4/0078-trzebinia.html",
 "przystanki/0086.html",
 "przystanki/0377.html"
]){
 const html=read(p);
 assert.ok(html.includes("course-panel.js?v=20261205"),"Missing route drawer "+p);
 assert.ok(html.includes("trip-route.js?v=20261205"),"Missing map matching helper "+p);
 if(p.includes("/4/"))assert.ok(html.includes('data-course-available="true"'),"Course data unavailable "+p);
}
assert.ok(read("rozklady/4/0377-libiaz.html").includes("Przystanek końcowy"));
assert.ok(read("rozklady/4/0078-trzebinia.html").includes("Przystanek końcowy"));
// Chronological pages use the same normalized source data and both route directions.
for(const [stopId,day,tm,dir] of [
 ["0086","workday","05:54",1],["0092","holiday","14:04",1],
 ["0377","workday","12:45",2],["0119","workday","13:34",2]
]){
 const arrivals=get("data/odjazdy/"+stopId+".json").departures.filter(x=>
   x.line==="4"&&x.day_type===day&&x.time===tm&&x.direction_slug===line.directions[dir-1].slug);
 assert.equal(arrivals.length,1,"Chronological departure missing "+stopId+" "+tm);
 const found=route.findTripForDeparture(arrivals[0],stopId,line,data);
 assert.ok(found.trip,"The map couldn't recognize "+stopId+" "+tm+": "+found.error);
 assert.ok(route.findBoardingIndex(found.trip,stopId,tm)>=0);
}
console.log("OK line 4: 155 courses, 3597 exact Excel stop times, 3442 departures, C/L/M/V combinations, terminals, map, left drawer.");
