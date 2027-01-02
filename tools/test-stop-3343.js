#!/usr/bin/env node
"use strict";
/* Regulice Magazyn (1)/(2): geo data, real line 44 service, map marker visibility
 * at low/high zoom and live selection of platform 2 without duplicate stops. */
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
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

const htmlMap=read("mapa.html"),mapJS=read("js/mapa.js");
assert.ok(htmlMap.includes("js/mapa.js?v=20270102-regulice-pair"));
assert.ok(htmlMap.includes(".regulice-pair-marker"));
assert.ok(htmlMap.includes(".regulice-pair-choice"));
assert.ok(mapJS.includes("'data/stops/babice-alwernia.geojson'"));
assert.ok(mapJS.includes("20270102-regulice-pair"));
assert.ok(mapJS.includes("paired ? REGULICE_SEPARATE_ZOOM + 1 : 16"));
assert.ok(mapJS.includes("if (paired) updateRegulicePair();"));
assert.ok(mapJS.includes("updateRegulicePair();"));

// Execute the real stop-pair UI logic in an isolated simulated Leaflet map.
// At small zoom show one clickable "1+2" marker; at zoom 17+ reveal both
// original markers and preserve their geographic coordinates.
const start=mapJS.indexOf("// Dwa przystanki Regulice Magazyn");
const end=mapJS.indexOf("// Wczytywanie plików GeoJSON z przystankami.",start);
assert.ok(start>0&&end>start,"Actual map pair logic must be present");
const fake={
 zoom:10,
 layers:new Set(),
 listeners:{},
 on(event,fn){this.listeners[event]=fn;},
 getZoom(){return this.zoom;},
 hasLayer(layer){return this.layers.has(layer);},
 removeLayer(layer){this.layers.delete(layer);}
};
function stopFor(feature){
 const [lon,lat]=feature.geometry.coordinates;
 const element={style:{}};
 const layer={
   style:null,
   setStyle(next){this.style=next;},
   getElement(){return element;}
 };
 return{
  stop_id:feature.properties.stop_id,layer,element,
  latlng:{lat,lng:lon}
 };
}
const oneStop=stopFor(stops1356[0]),twoStop=stopFor(stops3343[0]);
const indexForTest=new Map([["1356",oneStop],["3343",twoStop]]);
let cluster=null,selected=null;
const fakeL={
 divIcon(options){return options;},
 marker(position,options){
  cluster={
   position,options,events:{},popup:"",
   bindPopup(html){this.popup=html;return this;},
   on(name,callback){this.events[name]=callback;return this;},
   addTo(map){map.layers.add(this);return this;}
  };
  return cluster;
 }
};
const context=vm.createContext({
 L:fakeL,map:fake,stopIndex:indexForTest,
 focusStopFromSearch(stop){selected=stop.stop_id;}
});
vm.runInContext(mapJS.slice(start,end),context,{timeout:1000});
assert.equal(typeof fake.listeners.zoomend,"function","Zoom update handler not registered");
vm.runInContext("updateRegulicePair();",context);
assert.equal(fake.layers.size,1);
assert.ok(cluster,"No combined platform marker");
assert.ok(cluster.popup.includes('data-regulice-stop-id="1356"'));
assert.ok(cluster.popup.includes('data-regulice-stop-id="3343"'));
assert.equal(oneStop.layer.style.opacity,0);
assert.equal(twoStop.layer.style.fillOpacity,0);
assert.equal(twoStop.element.style.pointerEvents,"none");
assert.ok(Math.abs(cluster.position[0]-50.07751)<0.000001);
assert.ok(Math.abs(cluster.position[1]-19.53122)<0.000001);
assert.equal(cluster.options.icon.html,'<span class="regulice-pair-symbol">1 + 2</span>');

// Selecting "peron 2" from popup invokes search/focus on actual stop 3343.
const buttons=["1356","3343"].map(id=>({
 dataset:{reguliceStopId:id},
 callbacks:{},
 addEventListener(event,fn){this.callbacks[event]=fn;}
}));
cluster.events.popupopen({
 popup:{getElement(){return{querySelectorAll(){return buttons;}};}}
});
buttons[1].callbacks.click();
assert.equal(selected,"3343","Popup must select platform 2 by its real ID");
fake.zoom=18;
fake.listeners.zoomend();
assert.equal(fake.layers.size,0,"Combined marker should disappear when zoomed");
assert.equal(oneStop.layer.style.opacity,1);
assert.equal(twoStop.layer.style.fillOpacity,0.9);
assert.equal(twoStop.element.style.pointerEvents,"");
fake.zoom=11;
fake.listeners.zoomend();
assert.equal(fake.layers.size,1,"Combined marker should reappear when zoomed out");
assert.equal(twoStop.element.style.pointerEvents,"none");

console.log("OK Regulice Magazyn: 3343 unique, 66 departures, both real coordinates; pair marker at low zoom, distinct clickable stops at zoom 17+.");
