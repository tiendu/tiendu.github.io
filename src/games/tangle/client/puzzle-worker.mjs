import {generatePuzzle} from '../engine/balanced/puzzle.mjs';
self.onmessage=async({data:{seed}})=>{try{self.postMessage({seed,board:await generatePuzzle(seed)})}catch(error){self.postMessage({seed,error:String(error?.message??error)})}};
