// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type BaseLayerType = "street" | "satellite" | "shadedRelief" | "custom";
export type OverlayLayerType = BaseLayerType | "seaMarks" | "isobaths";

export type TileLayerSpec = {|
  kind: "xyz" | "wms",
  url: string,
  attribution: string,
  maxZoom: number,
  maxNativeZoom?: number,
  wms?: {| layers: string, format: string, transparent: boolean |},
|};

const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const ESRI_ATTR =
  "Tiles &copy; Esri &mdash; Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community";
const GEBCO_ATTR = "GEBCO grayscale bathymetry, NOAA NCEI";
const SEA_ATTR = '&copy; <a href="https://www.openseamap.org">OpenSeaMap</a> contributors';

export function tileXYToQuadKey(x: number, y: number, z: number): string {
  let quad = "";
  for (let i = z; i > 0; i--) {
    let digit = 0;
    const mask = 1 << (i - 1);
    if ((x & mask) !== 0) {
      digit += 1;
    }
    if ((y & mask) !== 0) {
      digit += 2;
    }
    quad += String(digit);
  }
  return quad;
}

export function specForLayer(type: OverlayLayerType, customTileUrl: string, maxTileLevel: number): ?TileLayerSpec {
  if (type === "street") {
    return {
      kind: "xyz",
      // OSM.org blocks some unidentified clients. openstreetmap.de serves the same OSM raster tiles.
      url: "https://tile.openstreetmap.de/{z}/{x}/{y}.png",
      attribution: OSM_ATTR,
      maxZoom: 19,
    };
  }
  if (type === "satellite") {
    return {
      kind: "xyz",
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      attribution: ESRI_ATTR,
      maxZoom: 19,
    };
  }
  if (type === "shadedRelief") {
    return {
      kind: "xyz",
      url:
        "https://tiles.arcgis.com/tiles/C8EMgrsFcRFL6LrL/arcgis/rest/services/GEBCO_grayscale_basemap_NCEI/MapServer/tile/{z}/{y}/{x}",
      attribution: GEBCO_ATTR,
      maxZoom: 18,
      maxNativeZoom: 10,
    };
  }
  if (type === "seaMarks") {
    return {
      kind: "xyz",
      url: "https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png",
      attribution: SEA_ATTR,
      maxZoom: 18,
    };
  }
  if (type === "isobaths") {
    return {
      kind: "wms",
      url: "https://depth.openseamap.org/geoserver/openseamap/wms",
      attribution: SEA_ATTR,
      maxZoom: 18,
      wms: { layers: "openseamap:contour,openseamap:contour2", format: "image/png", transparent: true },
    };
  }
  if (type === "custom") {
    const url = (customTileUrl || "").trim();
    if (!url) {
      return null;
    }
    const zoom = Number.isFinite(maxTileLevel) && maxTileLevel > 0 ? maxTileLevel : 19;
    return {
      kind: "xyz",
      url,
      attribution: "Custom tiles",
      maxZoom: zoom,
      maxNativeZoom: zoom,
    };
  }
  return null;
}

export function createLeafletLayer(L: any, spec: TileLayerSpec, opacity: number): any {
  if (spec.kind === "wms" && spec.wms) {
    return L.tileLayer.wms(spec.url, {
      layers: spec.wms.layers,
      format: spec.wms.format,
      transparent: spec.wms.transparent,
      attribution: spec.attribution,
      maxZoom: spec.maxZoom,
      opacity,
    });
  }
  const options: any = {
    attribution: spec.attribution,
    maxZoom: spec.maxZoom,
    opacity,
    crossOrigin: true,
  };
  if (spec.maxNativeZoom != null) {
    options.maxNativeZoom = spec.maxNativeZoom;
  }
  if (spec.url.includes("{quadkey}")) {
    const QuadKeyLayer = L.TileLayer.extend({
      getTileUrl(coords: { x: number, y: number, z?: number }) {
        const z = coords.z != null ? coords.z : this._getZoomForUrl();
        return L.Util.template(this._url, {
          s: this._getSubdomain(coords),
          x: coords.x,
          y: coords.y,
          z,
          r: L.Browser.retina ? "@2x" : "",
          quadkey: tileXYToQuadKey(coords.x, coords.y, z),
          subdomain: this._getSubdomain(coords),
        });
      },
    });
    return new QuadKeyLayer(spec.url, options);
  }
  return L.tileLayer(spec.url, options);
}
