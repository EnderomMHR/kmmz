#!/usr/bin/env node
"use strict";
/* The selected bus course overlays *all* its stops as independent markers,
 * while unrelated stop clusters remain unchanged. Includes real 44 and 43
 * journeys, circular/repeated stops, missing geolocation and lifecycle tests. */
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=file=>fs.readFileSync(path.join(root,file),"utf8");
const get=file=>JSON.parse(read(file));
const js=read("js/mapa.js");
const html=read("mapa.html");
const tripRoute=require("../js/trip-route.js");

assert.ok(html.includes("js/mapa.js?v=20270102-trip-route-stops"),
  "Browser must fetch the updated map script rather than a cached version");
assert.ok(html.includes(".kmmz-trip-route-stop-icon"));
assert.ok(html.includes("leaflet.markercluster"));
assert.ok(js.includes("stopClusters.addLayers(stopsLayer.getLayers())"),
  "The background cluster group must remain enabled");
assert.ok(js.includes("stopClusters.zoomToShowLayer(stop.layer"),
  "Search and course panel focus must still reveal ordinary clustered stops");
assert.ok(js.includes("tripRouteLayer.clearLayers()"),
  "Closing or changing courses must remove the route overlay");

const drawStart=js.indexOf("function drawSelectedTrip(rows) {");
const drawEnd=js.indexOf("function renderSelectedTrip(",drawStart);
const closeStart=js.indexOf("function closeTripRoute() {");
const closeEnd=js.indexOf("function focusTripStop(",closeStart);
assert.ok(drawStart>0&&drawEnd>drawStart&&closeStart>0&&closeEnd>closeStart);

const features=fs.readdirSync(path.join(root,"data/stops"))
 .filter(x=>x.endsWith(".geojson"))
 .flatMap(file=>get("data/stops/"+file).features);
const lookup=new Map(features.map(f=>[
 String(f.properties.stop_id),
 {
  stop_id:String(f.properties.stop_id),
  stop_name:f.properties.name,
  name:f.properties.name,
  platform:f.properties.platform,
  zone:f.properties.zone,
  properties:f.properties,
  latlng:{lat:f.geometry.coordinates[1],lng:f.geometry.coordinates[0]}
 }
]));
assert.equal(lookup.size,features.length,"Every physical stop has a unique ID");
assert.ok(lookup.has("3343")&&lookup.has("1356"));
const data44=get("data/rozklady/linie/44.json");
const trips44=get("data/trips/044.json");
const first44=trips44.trips.find(t=>t.trip_id==="044-2-0-R-01");
assert.ok(first44,"Expected full direction-to-Zrodla course");
const rows44=tripRoute.getTripStopRows(first44,data44,lookup);
assert.ok(rows44.length>=25);
assert.ok(rows44.some(s=>s.stop_id==="3343"));
assert.ok(rows44.every(s=>s.latlng),"Source line 44 must have geo-coordinates");

const layers=[];
const routeLayer={
 clearCount:0,
 addLayer(layer){layers.push(layer);},
 clearLayers(){layers.length=0;this.clearCount++;},
 getLayers(){return layers;}
};
const map={
 setViews:[],bounds:[],
 fitBounds(bounds,options){this.bounds.push({bounds,options});},
 setView(latlng,zoom,options){this.setViews.push({latlng,zoom,options});}
};
const clickedStops=[];
const L={
 marker(latlng,options){
  return {
   type:"marker",latlng,options,popup:null,handlers:{},
   addTo(group){group.addLayer(this);return this;},
   bindPopup(content){this.popup=content;return this;},
   on(name,callback){this.handlers[name]=callback;return this;}
  };
 },
 divIcon(options){return options;},
 polyline(coords,options){
  return{
   type:"polyline",coords,options,
   addTo(group){group.addLayer(this);return this;},
   bringToBack(){this.back=true;return this;}
  };
 },
 latLngBounds(points){return {points};}
};
const panel={classList:{removed:[],remove(v){this.removed.push(v);}}};
const context=vm.createContext({
 L,map,stopIndex:lookup,tripRouteLayer:routeLayer,tripPanel:panel,
 tripSelectionToken:7,activeTripRows:rows44,
 window:{matchMedia(){return {matches:false};}},
 getZoneColor:zone=>zone==="Babice-Alwernia"?"#dd7e6b":"#005bbb",
 escapeHtml:v=>String(v).replaceAll("&","&amp;").replaceAll("<","&lt;"),
 openStopPanel:p=>clickedStops.push(p.stop_id),
 stopClusters:{layers:new Array(features.length)},
});
vm.runInContext(js.slice(drawStart,drawEnd)+js.slice(closeStart,closeEnd),context,{timeout:1500});
const draw=rows=>vm.runInContext("drawSelectedTrip(inputRows)",context,{timeout:1500,breakOnSigint:false});
function show(rows){
 context.inputRows=rows;
 draw();
 return routeLayer.getLayers().slice();
}
function markers(layers){return layers.filter(x=>x.type==="marker");}
function paths(layers){return layers.filter(x=>x.type==="polyline");}

let plotted=show(rows44);
const uniqueStops=new Set(rows44.filter(r=>r.latlng).map(r=>r.stop_id));
assert.equal(markers(plotted).length,uniqueStops.size,
 "Every visited physical stop is drawn exactly once, outside clusters");
assert.ok(paths(plotted).length>=1);
assert.ok(paths(plotted).every(p=>p.back&&p.options.interactive===false));
assert.equal(context.stopClusters.layers.length,features.length,
 "All original clusters and stops remain untouched when drawing a course");
assert.equal(map.bounds.at(-1).options.maxZoom,14,
 "Route still fits within the existing maximum zoom");
for(const m of markers(plotted)){
 assert.ok(m.options.zIndexOffset>=1000,"Route stop must appear over count clusters");
 assert.ok(m.options.icon.className.includes("kmmz-trip-route-stop-icon"));
 assert.ok(m.options.icon.html.includes("kmmz-stop-dot"));
 assert.ok(m.popup.includes("Planowa godzina przejazdu"));
 assert.equal(typeof m.handlers.click,"function");
}
const termini=markers(plotted).filter(m=>m.options.icon.className.includes("is-endpoint"));
assert.equal(termini.length,2,"Beginning and end of the course remain highlighted");
assert.ok(termini.every(m=>m.options.icon.html.includes("#f5c400")));
const regular=markers(plotted).find(m=>m.options.title.startsWith("Regulice Magazyn (2)"));
assert.ok(regular,"Regulice Magazyn (2) must remain visible on route 44 at low zoom");
assert.ok(regular.options.icon.html.includes("#dd7e6b"));
assert.ok(regular.popup.includes("3343"));
regular.handlers.click();
assert.equal(clickedStops.at(-1),"3343","Clicking highlighted stop opens normal stop departures");
assert.equal(context.stopClusters.layers.length,features.length);

// Repeated positions are common on circular routes: only ONE marker per actual stop.
const repeatedRows=[...rows44,{...rows44[4],first:false,last:false,time:"23:48"}];
plotted=show(repeatedRows);
assert.equal(markers(plotted).length,uniqueStops.size);
assert.equal(paths(plotted).length,1,"The route remains a connected path with repeated calls");

// If one stop is missing coordinates, neither marker nor a false connecting
// segment should be rendered across it.
const middle=Math.floor(rows44.length/2);
const missingRows=rows44.map((r,i)=>i===middle?{...r,latlng:null}:r);
plotted=show(missingRows);
assert.equal(markers(plotted).length,uniqueStops.size-1);
assert.equal(paths(plotted).length,2,"Do not connect two stops across missing coordinates");

// Selecting a different course removes every marker from the former course.
const data43=get("data/rozklady/linie/43.json");
const trips43=get("data/trips/043.json");
const rows43=tripRoute.getTripStopRows(trips43.trips[0],data43,lookup);
assert.ok(rows43.length>=20&&rows43.every(s=>s.latlng));
plotted=show(rows43);
const ids43=new Set(rows43.map(r=>r.stop_id));
assert.equal(markers(plotted).length,ids43.size);
assert.equal(paths(plotted).length,1);
assert.equal(context.stopClusters.layers.length,features.length);
assert.ok(routeLayer.clearCount>=4,"Every course render replaces old overlay rather than stacking it");

// Closing clears all route markers but leaves network-wide clusters untouched.
vm.runInContext("closeTripRoute()",context);
assert.equal(routeLayer.getLayers().length,0);
assert.equal(context.activeTripRows,null);
assert.equal(context.tripSelectionToken,8);
assert.ok(panel.classList.removed.includes("open"));
assert.equal(context.stopClusters.layers.length,features.length);

console.log("OK selected trip stop markers: all "+uniqueStops.size+
 " distinct stops in line 44 (including 3343), unchanged background clusters, popups/panels, missing coordinates, circular stops, course switch and close.");
