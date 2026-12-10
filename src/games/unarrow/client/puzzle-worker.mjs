import { buildPuzzle } from '../puzzle-v7.mjs';
self.onmessage=({data:seed})=>{try{self.postMessage({seed,puzzle:buildPuzzle(seed)});}catch(error){self.postMessage({seed,error:String(error?.message??error)});}};
