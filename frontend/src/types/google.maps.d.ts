declare namespace google {
  namespace maps {
    class Map {
      constructor(mapDiv: HTMLElement | null, opts?: any);
      panTo(latLng: any): void;
      setZoom(zoom: number): void;
      setOptions(opts: any): void;
    }
    class Marker {
      constructor(opts?: any);
      setMap(map: Map | null): void;
      addListener(eventName: string, handler: Function): any;
    }
    class Polyline {
      constructor(opts?: any);
      setMap(map: Map | null): void;
      addListener(eventName: string, handler: Function): any;
    }
    class Data {
      constructor(opts?: any);
      addGeoJson(geoJson: object, options?: any): any[];
      setStyle(style: any): void;
      addListener(eventName: string, handler: Function): any;
      setMap(map: Map | null): void;
    }
    enum ControlPosition {
      TOP_RIGHT = 1,
    }
    enum SymbolPath {
      CIRCLE = 0,
    }
    namespace Animation {
      const DROP: number;
    }
  }
}

interface Window {
  google?: typeof google;
  gm_authFailure?: () => void;
  L?: any;
}
