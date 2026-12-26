// Visual-only asset catalog. Terrain codes belong to the existing map engine.
// Ground images have a square footprint; optional groundVariants contains same-terrain alternatives.
// Low widths are tile percentages at reference sprite scale; width/height encode source aspect ratio.
// Tall art uses aspect ratio only; the shared renderer sets unit-relative height and safe bounds.
const vrTerrainRoot='Media/Terrain/Pixel/';
// Four orthogonal edge bits: north=1, east=2, south=4, west=8.
// Asset catalogue is static; every variant has identical edge pixels.
const vrWaterRoot=vrTerrainRoot+'Water/';
const vrWaterConnections=Object.freeze(Array.from({length:16},(_,mask)=>Object.freeze([
  vrWaterRoot+'River_'+mask+'_A.svg',vrWaterRoot+'River_'+mask+'_B.svg'
])));
const vrWaterBridges=Object.freeze({horizontal:vrWaterRoot+'Bridge_Horizontal.svg',vertical:vrWaterRoot+'Bridge_Vertical.svg'});
// Dimensions describe the full deck footprint, including the narrow edge rails.
// Structural overhang is independent of optional decoration settings.
const vrBridgeFootprint=Object.freeze({length:112,width:96,eligible:Object.freeze(['.','H','F'])});
const vrWaterGround=vrTerrainRoot+'Plains/Terrain_Plains_Base.png';
const vrTerrainAssetRegistry=Object.freeze({
  R:Object.freeze({ground:vrWaterGround,connects:Object.freeze(['R','B']),connections:vrWaterConnections}),
  B:Object.freeze({ground:vrWaterGround,connects:Object.freeze(['R','B']),connections:vrWaterConnections,bridges:vrWaterBridges,bridgeFootprint:vrBridgeFootprint}),
  '.':Object.freeze({
    ground:vrTerrainRoot+'Plains/Terrain_Plains_Base.png',
    low:Object.freeze([
      {path:vrTerrainRoot+'Plains/Decoration_Grass_01.png',width:19,height:19},
      {path:vrTerrainRoot+'Plains/Decoration_Rocks_01.png',width:27,height:12},
      {path:vrTerrainRoot+'Plains/Decoration_Shrub_01.png',width:25,height:15}
    ]),
    tall:Object.freeze([{path:vrTerrainRoot+'Plains/Decoration_Tree_01.png',width:64,height:57}])
  })
});

// Display-only layers. Keep the seeded Enhanced catalogue and gameplay codes intact.
const vrGrassKeys=['grass','grass2','grass3','grass4','grass5','grass6'];
const vrDioramaAssets=Object.freeze({
  sand:'Media/Terrain/Diorama/Sand.png',
  paving:'Media/Terrain/Diorama/Road.png',
  water:'Media/Terrain/Diorama/Water.png',
  sod:'Media/Terrain/Diorama/GrassPatch.png',
  pebbles:'Media/Terrain/Diorama/Pebbles.png',
  outpost:'Media/Terrain/Diorama/Outpost.png',
  haven:'Media/Terrain/Diorama/SafeHaven.png',
  ...Object.fromEntries(vrGrassKeys.map(key=>[key,'Media/Terrain/Diorama/G'+key.slice(1)+'.png'])),
  town:'Media/Terrain/Diorama/Town.png',
  forest:'Media/Terrain/Diorama/Forest.png'
});

const vrDioramaRivers=Object.freeze(Array.from({length:16},(_,mask)=>'Media/Terrain/Diorama/River_'+mask+'.svg'));
const vrDioramaBridges=Object.freeze({
  horizontal:'Media/Terrain/Diorama/Bridge_horizontal.svg',
  vertical:'Media/Terrain/Diorama/Bridge_vertical.svg'
});

const vrHillAssets=Object.freeze({
  Hill:'Media/Terrain/Diorama/Hill.png',
  Shelf:'Media/Terrain/Diorama/Shelf.png',
  Ridge:'Media/Terrain/Diorama/Ridge.png'
});
