#!/usr/bin/env node
"use strict";
/* Map clustering must cover ALL KMMZ stops, show real stop counts,
 * expose each platform in search and preserve stop/route interaction. */
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
const html=read("mapa.html");
const js=read("js/mapa.js");

const leaflet=html.indexOf('<script src="https://unpkg.com/leaflet/dist/leaflet.js"></script>');
const plugin=html.indexOf('<script src="https://unpkg.com/leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js"></script>');
const scriptTag=html.indexOf('<script src="js/mapa.js?v=20270102-all-stops-clusters"></script>');
assert.ok(leaflet>0&&leaflet<plugin&&plugin<scriptTag,"Leaflet markercluster must load between Leaflet and map app");
assert.ok(html.includes('https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.css'));
assert.ok(html.includes(".kmmz-stop-icon"));
assert.ok(html.includes(".kmmz-stop-cluster-count"));
assert.ok(!html.includes(".regulice-pair-marker"),"Remove bespoke Regulice 1+2 marker styles");
assert.ok(!js.includes("updateRegulicePair")&&!js.includes("REGULICE_PAIR_IDS"));
assert.ok(js.includes("fetch(\`\${file}?v=20270102-all-stops-clusters\`"));
assert.ok(js.includes("stopClusters.addLayers(stopsLayer.getLayers())"),
  "Cluster group must receive every GeoJSON marker");

const sourceStart=js.indexOf("const stopClusters = L.markerClusterGroup(");
const sourceEnd=js.indexOf("// Wczytywanie plików GeoJSON z przystankami.",sourceStart);
assert.ok(sourceStart>=0&&sourceEnd>sourceStart);
const source=js.slice(sourceStart,sourceEnd);
const normalize=js.slice(js.indexOf("function normalizeSearchText("),js.indexOf("function hideSearchResults()"));
const search=js.slice(js.indexOf("function getSearchResults("),js.indexOf("function renderSearchResults("));
const focus=js.slice(js.indexOf("function focusStopFromSearch("),
 js.indexOf('stopSearchInput.addEventListener("input",',js.indexOf("function focusStopFromSearch(")));
const tripFocus=js.slice(js.indexOf("function focusTripStop("),js.indexOf("function drawSelectedTrip("));

const features=fs.readdirSync(path.join(root,"data/stops"))
 .filter(x=>x.endsWith(".geojson"))
 .flatMap(file=>JSON.parse(read("data/stops/"+file)).features);
assert.ok(features.length>=3200,"The project-wide map should have thousands of stops");
const ids=features.map(f=>String(f.properties.stop_id));
assert.equal(ids.length,new Set(ids).size,"Every map stop should have a unique ID");
const first=features.find(f=>f.properties.stop_id==="1356");
const second=features.find(f=>f.properties.stop_id==="3343");
const elsewhere=features.find(f=>f.properties.stop_id!=="1356"&&f.properties.stop_id!=="3343");
assert.ok(first&&second&&elsewhere);
assert.deepEqual(first.geometry.coordinates,[19.53132,50.07751]);
assert.deepEqual(second.geometry.coordinates,[19.53112,50.07751]);

const map={
  zoom:10,views:[],
  getZoom(){return this.zoom;},
  setView(pos,zoom,opt){
    this.zoom=zoom;this.views.push({pos,zoom,opt});return this;
  }
};
const group={
  options:null,layers:[],visibleRequests:[],
  addTo(){return this;},
  addLayers(layers){this.layers.push(...layers);return this;},
  zoomToShowLayer(layer,cb){this.visibleRequests.push(layer);cb();}
};
const fakeGeo={
  options:null,layers:[],
  addData(data){
    for(const f of data.features){
      const latlng={lat:f.geometry.coordinates[1],lng:f.geometry.coordinates[0]};
      const marker=this.options.pointToLayer(f,latlng);
      this.options.onEachFeature(f,marker);
      this.layers.push(marker);
    }
    return this;
  },
  getLayers(){return this.layers;}
};
const L={
 markerClusterGroup(options){group.options=options;return group;},
 geoJSON(unused,options){fakeGeo.options=options;return fakeGeo;},
 marker(latlng,options){
   return{
     latlng,options,events:{},popup:null,popupCount:0,
     bindPopup(html){this.popup=html;return this;},
     on(evt,handler){this.events[evt]=handler;return this;},
     openPopup(){this.popupCount++;}
   };
 },
 divIcon(options){return options;},
 latLng(lat,lng){return{lat,lng};}
};
const allStops=[],stopIndex=new Map(),panelClicks=[],rendered=[];
const searchInput={value:""};
const context=vm.createContext({
 L,map,allStops,stopIndex,
 getZoneColor(zone){return zone==="Babice-Alwernia"?"#dd7e6b":"#005bbb";},
 escapeHtml:s=>String(s),
 renderPopupLines:id=>rendered.push(id),
 openStopPanel:p=>panelClicks.push(p.stop_id),
 setTimeout(callback){callback();},
 hideSearchResults(){},
 stopSearchInput:searchInput,
 activeTripRows:null
});
vm.runInContext(normalize+search+source+focus+tripFocus,context,{timeout:2000});
assert.equal(typeof group.options.iconCreateFunction,"function");
assert.equal(group.options.zoomToBoundsOnClick,true);
assert.equal(group.options.spiderfyOnMaxZoom,true);
assert.ok(group.options.maxClusterRadius(9)>group.options.maxClusterRadius(13));
assert.ok(group.options.maxClusterRadius(13)>group.options.maxClusterRadius(16));
assert.ok(group.options.maxClusterRadius(16)>group.options.maxClusterRadius(18));
for(const [count,tier,size] of [[2,"small",40],[44,"medium",48],[3230,"large",56]]){
 const icon=group.options.iconCreateFunction({getChildCount(){return count;}});
 assert.ok(icon.className.includes("kmmz-stop-cluster--"+tier));
 assert.deepEqual(Array.from(icon.iconSize),[size,size]);
 assert.ok(icon.html.includes(String(count)), "Cluster icon must show stop count");
 assert.ok(!icon.html.includes("1 + 2"),"No special Regulice pair icon");
}

fakeGeo.addData({type:"FeatureCollection",features:[first,second,elsewhere]});
const individual=fakeGeo.getLayers();
assert.equal(individual.length,3);
assert.equal(stopIndex.size,3);
assert.equal(allStops.length,3);
assert.equal(new Set(individual).size,3);
assert.ok(individual.every(layer=>layer.options.icon.className==="kmmz-stop-icon"));
assert.ok(individual.every(layer=>layer.options.icon.html.includes("kmmz-stop-dot")));
assert.deepEqual([stopIndex.get("3343").latlng.lat,stopIndex.get("3343").latlng.lng],[50.07751,19.53112]);
assert.deepEqual([stopIndex.get("1356").latlng.lat,stopIndex.get("1356").latlng.lng],[50.07751,19.53132]);
group.addLayers(fakeGeo.getLayers());
assert.equal(group.layers.length,3,"Every stop (including both Regulice platforms) enters the clusterer");

const searchResult=vm.runInContext('getSearchResults("3343")',context);
assert.equal(searchResult.length,1);
assert.equal(searchResult[0].stop_id,"3343");
assert.equal(vm.runInContext('getSearchResults("Regulice Magazyn")',context).length,2);

// Focusing a stop hidden in a cluster must reveal its exact marker before popup.
vm.runInContext('focusStopFromSearch(stopIndex.get("3343"))',context);
assert.equal(map.views.at(-1).zoom,17);
assert.equal(group.visibleRequests.at(-1),stopIndex.get("3343").layer);
assert.equal(stopIndex.get("3343").layer.popupCount,1);
assert.equal(panelClicks.at(-1),"3343");
assert.equal(rendered.at(-1),"3343");
assert.ok(stopIndex.get("3343").layer.popup.includes("3343"));
vm.runInContext('focusStopFromSearch(stopIndex.get("1356"))',context);
assert.equal(group.visibleRequests.at(-1),stopIndex.get("1356").layer);
assert.equal(panelClicks.at(-1),"1356");
assert.equal(map.views.at(-1).zoom,17);

// Route panel stop interaction remains functional after switching from circle to markers.
context.activeTripRows=[{...stopIndex.get("3343")}];
vm.runInContext("focusTripStop(0)",context);
assert.equal(group.visibleRequests.at(-1),stopIndex.get("3343").layer);
assert.equal(stopIndex.get("3343").layer.popupCount,2);
assert.equal(rendered.at(-1),"3343");

console.log("OK map clusters: "+features.length+" unique stops, real count badges, zoom groups, both Regulice platforms searchable, stop and route panels intact.");
