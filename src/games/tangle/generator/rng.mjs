export function rng(seed){let x=seed|0;return()=>{x=x+0x6D2B79F5|0;let t=Math.imul(x^x>>>15,x|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296}}
