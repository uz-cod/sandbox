/* Signposts at junctions and named landmarks for the road book of generated routes
   (src/route-describe.js). Either:  node tools/fetch-guideposts.mjs
   or paste at https://overpass-turbo.eu, Run, Export -> "raw OSM data" (download) and save the
   file as AI/lecco-3d/data/osm/guideposts.json. */
[out:json][timeout:180][bbox:45.77,9.235,46.0,9.565];
(
  node["information"="guidepost"];
  node["tourism"="information"]["name"]["information"~"board|map|guidepost"];
  relation["type"="destination_sign"];
  node["natural"="saddle"]["name"];
  node["mountain_pass"="yes"]["name"];
  node["natural"="spring"]["name"];
  node["amenity"="drinking_water"];
  node["amenity"="place_of_worship"]["name"];
  way["amenity"="place_of_worship"]["name"];
  node["historic"="wayside_shrine"]["name"];
  node["tourism"="viewpoint"]["name"];
);
out body geom;
