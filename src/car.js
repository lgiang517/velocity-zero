import {IMPORTED_MODELS,loadImportedCar,createImportedCar,carModelReady} from './imported-car.js';
import {CARS} from './physics.js';

// Only the authored vehicle roster is available to the game.
export async function loadCarModel(config){
 if(!IMPORTED_MODELS[config.id])throw new Error('Unsupported vehicle: '+config.id);
 await loadImportedCar(config.id);
}
// Warm traffic and patrol cars concurrently, but never block the player on them.
export async function loadCarModels(preferred=CARS[0],load=loadCarModel){
 const lineup=[...new Set([preferred,CARS[0],CARS[1]])];
 const attempts=lineup.map(async vehicle=>{
  try{await load(vehicle);return vehicle;}
  catch(error){console.warn('Vehicle unavailable',vehicle.id,error);return null;}
 });
 for(const attempt of attempts){
  const vehicle=await attempt;
  if(vehicle)return vehicle;
 }
 // Keep the 812 lazy except when neither of the normal starters is available.
 if(!lineup.includes(CARS[2])){
  try{await load(CARS[2]);return CARS[2];}
  catch(error){console.warn('Vehicle unavailable',CARS[2].id,error);}
 }
 throw new Error('No vehicle models could be loaded. Check your network and try again.');
}

// Select the whole configuration once at race start so colliders and meshes match.
export function raceCarConfig(preferred,playerCar,ready=carModelReady){
 return ready(preferred.id)?preferred:playerCar;
}
export function createCar(config,color='#e85824',simple=false){
 if(!IMPORTED_MODELS[config.id])throw new Error('Unsupported vehicle: '+config.id);
 return createImportedCar(config,color,simple);
}
