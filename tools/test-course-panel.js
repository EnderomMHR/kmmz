#!/usr/bin/env node
"use strict";
/* Regression tests for the left-side KMMZ course drawer and generated pages. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const route = require("../js/trip-route.js");
const panel = require("../js/course-panel.js");
const read = file => fs.readFileSync(path.join(ROOT, file), "utf8");
const json = file => JSON.parse(read(file));

assert.equal(panel.clockMinutes("04:45"), 285);
assert.equal(panel.clockMinutes("23:59"), 1439);
assert.ok(Number.isNaN(panel.clockMinutes("25:10")));
assert.ok(Number.isNaN(panel.clockMinutes("nonsense")));

const example = [
  {time:"09:00",stop_id:"001",stop_name:"Przystanek 1"},
  {time:"09:01",stop_id:"002",stop_name:"Przystanek 2"},
  {time:"09:02",stop_id:"003",stop_name:"Przystanek 3"},
  {time:"09:03",stop_id:"004",stop_name:"Przystanek 4"},
  {time:"09:07",stop_id:"005",stop_name:"Przystanek 5"},
  {time:"09:09",stop_id:"006",stop_name:"Przystanek 6"},
  {time:"09:10",stop_id:"007",stop_name:"Przystanek 7"},
  {time:"09:13",stop_id:"008",stop_name:"Przystanek 8"},
  {time:"09:15",stop_id:"009",stop_name:"Przystanek 9"}
];
const exampleOut = panel.createJourneyRows(example, 4);
assert.deepEqual(exampleOut.map(r=>r.duration), ["","","","","0 min","2 min","3 min","6 min","8 min"]);
assert.equal(exampleOut[3].past,true);
assert.equal(exampleOut[4].selected,true);
assert.equal(exampleOut[5].past,false);
assert.equal(panel.createJourneyRows(example,8).length,0,"Terminal arrival is not an allowed departure");
const overnight = panel.createJourneyRows([
  {time:"23:58",stop_name:"A"},
  {time:"00:02",stop_name:"B"},
  {time:"00:15",stop_name:"C"}
],0);
assert.deepEqual(overnight.map(r=>r.duration), ["0 min","4 min","17 min"]);
assert.equal(panel.createJourneyRows([],0).length,0);

const l2 = json("data/rozklady/linie/2.json");
const t2 = json("data/trips/002.json");
const stop2 = json("data/odjazdy/0200.json");
const saturday0530 = stop2.departures.find(d=>d.line==="2"&&d.time==="05:30"&&d.day_type==="saturday");
assert.ok(saturday0530,"The corrected Saturday 05:30 departure must exist");
const chosen2 = route.findTripForDeparture(saturday0530,"0200",l2,t2);
assert.equal(chosen2.trip?.trip_id,"002-2-7-S-02");
const chosenIndex2 = route.findBoardingIndex(chosen2.trip,"0200","05:30");
assert.equal(chosenIndex2,0);
const names2 = route.getTripStopRows(chosen2.trip,l2,new Map());
assert.equal(names2[0].stop_name,"Olkusz Dworzec PKS");
assert.equal(panel.createJourneyRows(names2,chosenIndex2).at(-1).duration,"70 min");
assert.equal(names2.at(-1).stop_name,"Bukowno Przymiarki");

const z2 = json("data/odjazdy/0214.json");
const saturday0445 = z2.departures.find(d=>d.line==="2"&&d.time==="04:45"&&d.day_type==="saturday");
const chosen045 = route.findTripForDeparture(saturday0445,"0214",l2,t2);
assert.equal(chosen045.trip?.trip_id,"002-2-0-S-01");
const stopRepeat = json("data/odjazdy/0177.json");
for(const hour of ["05:09","05:33"]) {
  const d=stopRepeat.departures.find(x=>x.line==="2"&&x.time===hour&&x.day_type==="saturday");
  assert.ok(d);
  const found=route.findTripForDeparture(d,"0177",l2,t2);
  assert.equal(found.trip?.trip_id,"002-2-0-S-01");
  const ix=route.findBoardingIndex(found.trip,"0177",hour);
  assert.ok(ix>=0);
  const out=panel.createJourneyRows(route.getTripStopRows(found.trip,l2,new Map()),ix);
  assert.equal(out[ix].duration,"0 min");
  assert.ok(out.slice(0,ix).every(v=>v.duration===""&&v.past));
}
const l8 = json("data/rozklady/linie/8.json");
const t8 = json("data/trips/008.json");
const loop=t8.trips[0];
assert.equal(route.findBoardingIndex(loop,"0200",loop.stop_times[0].time),0);
assert.equal(route.findBoardingIndex(loop,"0200",loop.stop_times.at(-1).time),-1);
const l39=json("data/rozklady/linie/39.json");
const t39=json("data/trips/039.json");
const sample39=route.findTripForDeparture({
 line:"39",direction_slug:"jerzmanowice",day_type:"workday",
 time:"05:20",display_direction:"Jerzmanowice Centrum"
},"0791",l39,t39);
assert.equal(sample39.trip?.trip_id,"039-1-0-R-01");
const rows39=panel.createJourneyRows(route.getTripStopRows(sample39.trip,l39,new Map()),0);
assert.equal(rows39.length,23);
assert.equal(rows39.at(-1).duration,"49 min");

// The exact direction index is optional and must not break map callers.
const directions=[{slug:"duplicate"},{slug:"duplicate"}];
const duplicateData={directions};
const oneTrip={direction:2,service_code:"R",stop_times:[
 {stop_id:"0001",time:"11:00"},
 {stop_id:"0002",time:"11:10"}
]};
const exact=route.findTripForDeparture({
 direction_slug:"duplicate",direction_index:1,day_type:"workday",
 time:"11:00",display_direction:"X"
},"0001",duplicateData,{trips:[oneTrip]});
assert.equal(exact.trip,oneTrip);

for(const [file,root,stopId] of [
  ["rozklady/2/0200-laski.html","../../","0200"],
  ["rozklady/39/0791-jerzmanowice.html","../../","0791"],
  ["przystanki/0200.html","../","0200"],
  ["przystanki/0791.html","../","0791"]
]){
  const html=read(file);
  assert.ok(html.includes('data-course-root="'+root+'"'),"Missing relative data root: "+file);
  assert.ok(html.includes('data-course-stop-id="'+stopId+'"'),"Missing stop ID: "+file);
  assert.ok(html.includes('course-panel.css?v=20261205'),"Missing drawer CSS: "+file);
  assert.ok(html.includes('course-panel.js?v=20261205'),"Missing drawer script: "+file);
  assert.ok(html.indexOf("trip-route.js?v=20261205")<html.indexOf("course-panel.js?v=20261205"),"Script load order: "+file);
}
const page2=read("rozklady/2/0200-laski.html");
assert.ok(page2.includes('data-course-slug="laski"'));
assert.ok(page2.includes('data-course-available="true"'));
assert.ok(page2.includes('<div class="time">05:30<sup>LP</sup></div>'),
  "Keep legacy source HTML so the shared JS can enhance it non-destructively");
const stopPage=read("przystanki/0200.html");
assert.ok(stopPage.includes("data-course-available-lines="));
assert.ok(stopPage.includes('<div class="dep-time">05:30</div>'));
const js=read("js/course-panel.js");
assert.match(js,/enhanceTimetablePages/);
assert.match(js,/kmmz-cp-layer/);
assert.match(js,/kmmz-cp-row/);
assert.match(js,/Escape/);
assert.match(js,/kmmzSource/);
console.log("OK: course panel, exact line 2 Saturday variants, loops, elapsed times, generated page assets.");
