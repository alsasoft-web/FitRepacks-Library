export interface MapMedia {
  id?: number | string;
  title?: string;
  file_name?: string;
  url?: string;
}

export interface MapLocation {
  id: number | string;
  map_id?: number | string;
  category_id: number | string;
  title: string;
  description?: string | null;
  latitude: number | string;
  longitude: number | string;
  media?: MapMedia[];
}

export interface MapCategory {
  id: number | string;
  group_id?: number | string;
  title: string;
  icon?: string;
  locations_count?: number;
  color?: string | null;
  icon_color?: string | null;
  locations?: MapLocation[];
  wandFont?: string;
  wandGlyph?: string;
}

export interface MapGroup {
  id: number | string;
  game_id?: number | string;
  title: string;
  color?: string | null;
  categories?: MapCategory[];
}

export interface MapTileSet {
  name?: string;
  path?: string;
  extension?: string;
  pattern?: string;
  min_zoom?: number;
  max_zoom?: number;
  tiles_max_zoom?: number;
  tms?: boolean;
  bounds?: Record<string, { x: { min: number; max: number }; y: { min: number; max: number } }>;
}

export interface MapConfig {
  id?: number | string;
  title?: string;
  gameTitle?: string;
  slug?: string;
  tile_sets?: MapTileSet[];
  tilePattern?: string;
  tms?: boolean;
  initial_zoom?: number;
  min_zoom?: number;
  max_zoom?: number;
  start_lat?: number;
  start_lng?: number;
  center?: [number, number];
  markerSpritePositions?: Record<string, { x: number; y: number; width?: number; height?: number; pixelRatio?: number }>;
  markerImagesUrl?: string;
  markerImagesWidth?: number;
  markerImagesHeight?: number;
  iconsCssUrl?: string;
  icomoonUrl?: string;
  mgIconsUrl?: string;
  wandFonts?: Record<string, string>;
}

export interface MapData {
  game?: {
    id?: number | string;
    title?: string;
    slug?: string;
    config?: Record<string, any>;
  };
  map?: {
    id?: number | string;
    title?: string;
    slug?: string;
    start_lat?: number;
    start_lng?: number;
    tile_sets?: MapTileSet[];
    config?: any;
  };
  categories?: MapCategory[];
  groups?: MapGroup[];
  locations?: MapLocation[];
  mapConfig?: MapConfig;
  maps?: MapItem[];
  regions?: any[];
}

export interface MapItem {
  id?: number | string;
  title: string;
  slug: string;
  source?: "mapgenie" | "wand";
  url?: string;
  web_url?: string;
  locations_count?: number;
}

export interface MapViewerProps {
  gameSlug?: string;
  mapSlug?: string;
  gameTitle?: string;
  mapData?: MapData | null;
  storageKey?: string;
  style?: React.CSSProperties;
  className?: string;
  availableMaps?: MapItem[];
  currentMapSlug?: string;
  minZoom?: number;
  maxZoom?: number;
  isOverlay?: boolean;
  isSidebarOpen?: boolean;
  onSelectMap?: (slug: string) => void;
  onOpenOverlay?: () => void;
  onOpenAllMaps?: () => void;
  onToggleSidebar?: () => void;
  onCloseSidebar?: () => void;
  onClose?: () => void;
}

export interface MapViewerModalProps {
  opened: boolean;
  onClose: () => void;
  gameSlug?: string;
  mapSlug?: string;
  gameTitle?: string;
  mapData?: MapData | null;
  storageKey?: string;
  size?: string | number;
  height?: string | number;
  minZoom?: number;
  maxZoom?: number;
}
