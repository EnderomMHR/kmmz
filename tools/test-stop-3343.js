#!/usr/bin/env node
"use strict";
/* Regulice Magazyn: correct independent GeoJSON perons and line 44 service. */
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
const zones=fs.readdirSync(path.join(root,"data/stops"))
 .filter(x=>x.endsWith(".geojson"))
 .flatMap(file=>JSON.parse(read("data/stops/"+file)).features);
const stops3343=zones.filter(f=>String(f.properties.stop_id)==="3343");
const stops1356=zones.filter(f=>String(f.properties.stop_id)==="1356");
assert.equal(stops3343.length,1,"Stop ID 3343 must be globally unique");
assert.equal(stops1356.length,1);
assert.deepEqual(stops3343[0].properties,{stop_id:"3343",name:"Regulice Magazyn",platform:"2",zone:"Babice-Alwernia"});
assert.deepEqual(stops3343[0].geometry,{type:"Point",coordinates:[19.53112,50.07751]});
assert.deepEqual(stops1356[0].geometry,{type:"Point",coordinates:[19.53132,50.07751]});
const meters=(19.53132-19.53112)*111320*Math.cos(50.07751*Math.PI/180);
assert.ok(meters>13&&meters<16,"Two platforms should be around 14 m apart");

const index=read("przystanki.html");
const one=index.indexOf('href="przystanki/1356.html"');
const two=index.indexOf('href="przystanki/3343.html"');
const after=index.indexOf('href="przystanki/1358.html"');
assert.ok(one>=0&&one<two&&two<after);
assert.equal(index.split('href="przystanki/3343.html"').length,2);
const routePage=read("linie/44.html").split('<div class="column">');
assert.equal(routePage.length,3);
assert.ok(!routePage[1].includes("3343-zrodla.html"));
const left=routePage[2].indexOf("1464-zrodla.html");
const middle=routePage[2].indexOf("3343-zrodla.html");
const right=routePage[2].indexOf("1352-zrodla.html");
assert.ok(left>=0&&left<middle&&middle<right,"Correct placement in route 44");

const data=JSON.parse(read("data/odjazdy/3343.json"));
assert.equal(data.stop_id,"3343");
assert.equal(data.stop_name,"Regulice Magazyn");
assert.equal(data.platform,"2");
assert.equal(data.departures.length,66);
assert.deepEqual(data.served_lines.filter(x=>x.line==="44"),[
 {line:"44",main_direction:"Źródła",page:"rozklady/44/3343-zrodla.html"}
]);
assert.deepEqual(Object.fromEntries(["workday","saturday","sunday","holiday"]
 .map(day=>[day,data.departures.filter(x=>x.day_type===day).length])),
 {workday:25,saturday:17,sunday:17,holiday:7});
const page=read("przystanki/3343.html");
assert.ok(page.includes('data-course-stop-id="3343"'));
assert.ok(page.includes("Regulice Magazyn (2)"));
assert.ok(page.includes('href="../rozklady/44/3343-zrodla.html"'));
assert.ok(page.includes("course-panel.js?v=20261205"));

const map=read("mapa.html");
const mapJS=read("js/mapa.js");
assert.ok(map.includes("js/mapa.js?v=20270102-all-stops-clusters"));
assert.ok(map.includes("leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js"));
assert.ok(mapJS.includes("L.markerClusterGroup("));
assert.ok(mapJS.includes("stopClusters.addLayers(stopsLayer.getLayers())"));
assert.ok(!mapJS.includes("REGULICE_PAIR_IDS"));
assert.ok(!map.includes(".regulice-pair-marker"));
console.log("OK 3343 Regulice Magazyn (2): unique station, correct position, 66 departures, included in all-stop clustering.");
